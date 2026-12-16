#!/bin/sh
# Capture what the Web UI reads from a running DORSI, for the static demo.
#
#   capture-demo-data.sh <api-url> <out-dir>
#
# <api-url> is the DORSI HTTP port, such as http://127.0.0.1:3000. Only GET
# requests are sent: the lab is not changed. The demo (PUBLIC_DEMO=1) answers
# the UI from these files, see src/lib/demo/fixtures/lab.ts. Credentials come
# from DORSI_USER and DORSI_PASSWORD (admin and admin by default).
set -eu

api=${1:?api url}
out=${2:?out dir}
auth="${DORSI_USER:-admin}:${DORSI_PASSWORD:-admin}"

get() {
	# get <path> <file> [accept]
	curl -fsS -u "$auth" -H "Accept: ${3:-application/json}" "$api$1" -o "$out/$2"
}

mkdir -p "$out/device" "$out/layer"

get /restconf/data/ip-fabric:ip-fabric ip-fabric.json application/yang-data+json
get /device devices.json

devices=$(sed -e 's/.*\[//' -e 's/\].*//' -e 's/[",]/ /g' "$out/devices.json")
for d in $devices; do
	mkdir -p "$out/device/$d"
	get "/device/$d/info" "device/$d/info.json"
	get "/device/$d/log?format=xml" "device/$d/log.json"
	for view in running target; do
		for format in json xml gdata adata; do
			get "/device/$d/$view?format=$format" "device/$d/$view.$format" '*/*'
		done
	done
done

for layer in 0 1 2; do
	get "/layer/$layer" "layer/$layer.xml" application/yang-data+xml
	get "/layer/$layer" "layer/$layer.json" application/yang-data+json
	get "/layer/$layer?loose=true" "layer/$layer.adata" application/yang-data+acton-adata
done

# The demo may be public: mask device and user passwords in every format.
find "$out" -type f -exec perl -pi -e '
	s/("password":\s*")[^"]*"/$1********"/g;
	s/(<password>)[^<]*(<\/password>)/$1********$2/g;
	s/(password=\x27)[^\x27]*\x27/$1********\x27/g;
	s/(\.password = \x27)[^\x27]*\x27/$1********\x27/g;
' {} +
if grep -rqE 'clab@|\$2[aby]\$' "$out"; then
	echo "capture-demo-data: unmasked credentials remain in $out" >&2
	exit 1
fi

echo "captured $(echo $devices | wc -w | tr -d ' ') devices into $out"

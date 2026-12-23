<script lang="ts">
  import { listServiceModuleMeta } from '$lib/core/registry/service-modules';
  import { appHref } from '$lib/core/util/nav';

  const modules = listServiceModuleMeta();
</script>

<div class="page-header">
  <div>
    <h1>Services</h1>
  </div>
</div>

<section class="card services">
  <table>
    <thead>
      <tr>
        <th scope="col">Service</th>
        <th scope="col">What it holds</th>
        <th scope="col"><span class="sr-only">Actions</span></th>
      </tr>
    </thead>
    <tbody>
      {#each modules as module (module.id)}
        <tr>
          <td><a class="services__name" href={appHref(`/services/${module.id}`)}>{module.navLabel}</a></td>
          <td>{module.description}</td>
          <td class="services__actions"><a href={appHref(`/services/${module.id}/new`)}>New {module.title.toLowerCase()}</a></td>
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  /* As the devices table: sentence case and close rows. */
  .services th {
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    font-weight: 500;
  }

  .services td {
    padding-top: 9px;
    padding-bottom: 9px;
  }

  .services__name {
    font-weight: 600;
    color: var(--sw-text-primary);
    text-decoration: none;
  }

  .services__name:hover {
    color: var(--sw-accent);
    text-decoration: underline;
  }

  .services__actions {
    width: 1%;
    white-space: nowrap;
    text-align: right;
  }

  .services__actions a {
    text-decoration: none;
  }
</style>

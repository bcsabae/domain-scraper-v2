<script setup lang="ts">
import { useSession } from '@crm/vue';
import { NoticeHost, StateView } from '@crm/ui';
import NoAccessPage from './auth/NoAccessPage.vue';
import SignInPage from './auth/SignInPage.vue';
import WorkspaceChoicePage from './auth/WorkspaceChoicePage.vue';
import AppShell from './layout/AppShell.vue';

const session = useSession();
</script>

<template>
  <StateView v-if="session.status === 'loading'" loading />
  <SignInPage v-else-if="session.status === 'signed_out'" />
  <NoAccessPage v-else-if="session.status === 'no_access'" />
  <WorkspaceChoicePage v-else-if="session.status === 'choosing_workspace'" />
  <AppShell v-else>
    <RouterView />
  </AppShell>
  <NoticeHost />
</template>

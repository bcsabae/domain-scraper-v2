<script setup lang="ts">
import { useSession } from '@crm/vue';
import { computed } from 'vue';
import { Button, Select, StateView, NoticeHost } from '@crm/ui';
import SignIn from './SignIn.vue';
import WorkspacePicker from './WorkspacePicker.vue';

const session = useSession();
const workspaceOptions = computed(() => session.workspaces.map((w) => ({ value: w.id, label: w.name })));
const workspaceId = computed({ get: () => session.workspace?.id ?? '', set: (id: string) => session.selectWorkspace(id) });
</script>

<template>
  <StateView v-if="session.status === 'loading'" loading />
  <SignIn v-else-if="session.status === 'signed_out'" />
  <div v-else-if="session.status === 'no_access'" class="flex min-h-screen flex-col items-center justify-center gap-3 text-sm">
    <p>This login cannot use the app. It has no workspace as owner, member or integration.</p>
    <Button size="sm" @click="session.signOut()">Sign out</Button>
  </div>
  <WorkspacePicker v-else-if="session.status === 'choosing_workspace'" />
  <div v-else class="min-h-screen">
    <header class="flex items-center justify-between border-b border-border bg-surface px-6 py-3">
      <span class="font-semibold">CRM playground</span>
      <div class="flex items-center gap-3 text-sm">
        <Select v-if="session.workspaces.length > 1" v-model="workspaceId" :options="workspaceOptions" size="sm" class="w-auto" aria-label="Workspace" />
        <span v-else>{{ session.workspace?.name }}</span>
        <span class="text-muted-foreground">{{ session.user?.email }} · {{ session.role }}</span>
        <Button size="sm" @click="session.signOut()">Sign out</Button>
      </div>
    </header>
    <main class="mx-auto max-w-5xl px-6 py-6">
      <RouterView />
    </main>
    <NoticeHost />
  </div>
</template>

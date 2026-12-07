<script setup lang="ts">
import { useSession } from '@crm/vue';
import { Button, StateView } from '@crm/ui';
import SignIn from './SignIn.vue';
import WorkspacePicker from './WorkspacePicker.vue';

const session = useSession();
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
        <select
          v-if="session.workspaces.length > 1"
          aria-label="Workspace"
          class="h-8 rounded-md border border-border bg-surface px-2"
          :value="session.workspace?.id"
          @change="session.selectWorkspace(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="w in session.workspaces" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
        <span v-else>{{ session.workspace?.name }}</span>
        <span class="text-muted-foreground">{{ session.user?.email }} · {{ session.role }}</span>
        <Button size="sm" @click="session.signOut()">Sign out</Button>
      </div>
    </header>
    <main class="mx-auto max-w-5xl px-6 py-6">
      <RouterView />
    </main>
  </div>
</template>

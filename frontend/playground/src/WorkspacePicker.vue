<script setup lang="ts">
import { useSession } from '@crm/vue';
import { Button } from '@crm/ui';

const session = useSession();
</script>

<template>
  <div class="flex min-h-screen items-center justify-center">
    <div class="flex w-80 flex-col gap-3 rounded-md border border-border bg-surface p-6">
      <h1 class="text-lg font-semibold">Choose a workspace</h1>
      <Button v-for="w in session.workspaces" :key="w.id" class="justify-between" @click="session.selectWorkspace(w.id)">
        <span>{{ w.name }}</span>
        <span class="text-xs text-muted-foreground">{{ w.role }}</span>
      </Button>
      <Button variant="ghost" size="sm" @click="session.signOut()">Sign out</Button>
    </div>
  </div>
</template>

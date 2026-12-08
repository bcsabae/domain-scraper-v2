<script setup lang="ts">
import { useSession } from '@crm/vue';
import { Button } from '@crm/ui';
import AuthCard from './AuthCard.vue';

const session = useSession();
</script>

<template>
  <AuthCard title="Choose a workspace">
    <div class="flex flex-col gap-2">
      <Button v-for="w in session.workspaces" :key="w.id" class="justify-between" @click="session.selectWorkspace(w.id)">
        <span>{{ w.name }}</span>
        <span class="text-xs text-muted-foreground">{{ w.role }}</span>
      </Button>
    </div>
    <Button variant="ghost" size="sm" @click="session.signOut()">Sign out</Button>
  </AuthCard>
</template>

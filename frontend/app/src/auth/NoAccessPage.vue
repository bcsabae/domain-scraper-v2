<script setup lang="ts">
import { useSession } from '@crm/vue';
import { Button } from '@crm/ui';
import AuthCard from './AuthCard.vue';

const session = useSession();
</script>

<template>
  <AuthCard title="No workspace">
    <p class="text-sm">This login has no workspace it can use. Ask the workspace owner to add it, or sign in with another login.</p>
    <Button @click="session.signOut()">Sign out</Button>
  </AuthCard>
</template>

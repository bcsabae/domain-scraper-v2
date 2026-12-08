<script setup lang="ts">
import { Plus } from 'lucide-vue-next';
import { buttonClasses } from '@crm/ui';
import { ROUTES } from '../layout/navigation';
</script>

<template>
  <RouterLink :to="{ name: ROUTES.campaignNew }" :class="buttonClasses({ variant: 'primary' })">
    <Plus class="size-4" aria-hidden="true" />
    New campaign
  </RouterLink>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from 'vue-router';
import { useSession } from '@crm/vue';
import { Button, Select } from '@crm/ui';
import { NAV_ITEMS, ROUTES } from './navigation';

const session = useSession();
const route = useRoute();
const router = useRouter();

async function leaveThen(action: () => unknown) {
  const failure = await router.push({ name: ROUTES.campaigns });
  if (isNavigationFailure(failure, NavigationFailureType.aborted | NavigationFailureType.cancelled)) return;
  await action();
}
const inSection = (href: string, isActive: boolean) => isActive || route.path.startsWith(`${href}/`);
const workspaceOptions = computed(() => session.workspaces.map((w) => ({ value: w.id, label: w.name })));
const workspaceId = computed({ get: () => session.workspace?.id ?? '', set: (id: string) => void leaveThen(() => session.selectWorkspace(id)) });
</script>

<template>
  <div class="flex min-h-screen">
    <nav aria-label="Main" class="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-border bg-surface">
      <div class="px-5 py-4 text-sm font-semibold">Outreach CRM</div>
      <ul class="flex flex-col gap-0.5 px-2">
        <li v-for="item in NAV_ITEMS" :key="item.label">
          <RouterLink v-slot="{ href, navigate, isActive }" :to="item.to" custom>
            <a
              :href="href"
              class="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted"
              :class="inSection(href, isActive) ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground'"
              :aria-current="inSection(href, isActive) ? 'page' : undefined"
              @click="navigate"
            >
              <component :is="item.icon" class="size-4" aria-hidden="true" />
              {{ item.label }}
            </a>
          </RouterLink>
        </li>
      </ul>
      <div class="mt-auto flex flex-col gap-1 border-t border-border p-4 text-sm">
        <Select v-if="session.workspaces.length > 1" v-model="workspaceId" :options="workspaceOptions" size="sm" aria-label="Workspace" />
        <span v-else class="font-medium">{{ session.workspace?.name }}</span>
        <span class="truncate text-xs text-muted-foreground" :title="session.user?.email ?? undefined">{{ session.user?.email }}</span>
        <Button size="sm" variant="ghost" class="mt-1 -ml-3 justify-start" @click="leaveThen(() => session.signOut())">Sign out</Button>
      </div>
    </nav>
    <main class="min-w-0 flex-1 px-8 py-6">
      <slot />
    </main>
  </div>
</template>

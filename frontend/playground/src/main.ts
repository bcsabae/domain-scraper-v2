import '@crm/ui/styles.css';
import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { browserWorkspaceMemory, createCrm } from '@crm/vue';
import App from './App.vue';
import LeadsPage from './pages/LeadsPage.vue';
import PartsPage from './pages/PartsPage.vue';

const crm = createCrm({
  url: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
  storage: window.localStorage,
  workspaceMemory: browserWorkspaceMemory(),
});

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/parts' },
    { path: '/parts', component: PartsPage },
    { path: '/leads', component: LeadsPage },
  ],
});

createApp(App).use(crm).use(router).mount('#app');
void crm.start();

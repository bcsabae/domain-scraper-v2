import '@crm/ui/styles.css';
import { createApp } from 'vue';
import { browserWorkspaceMemory, createCrm } from '@crm/vue';
import App from './App.vue';
import { createAppRouter } from './router';

const crm = createCrm({
  url: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
  storage: window.localStorage,
  workspaceMemory: browserWorkspaceMemory(),
});

createApp(App).use(crm).use(createAppRouter()).mount('#app');
void crm.start();

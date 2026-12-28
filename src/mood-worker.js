// Счёт идёт отдельно от интерфейса, чтобы волна и касания не ждали.
import { features } from './features.js';
onmessage = ({ data }) => { let f = null; try { f = features(data); } catch { /* останется неизвестным */ } postMessage(f); };

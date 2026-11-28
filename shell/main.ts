import { mount } from 'svelte';
import './theme.css';
import App from './App.svelte';
import { closeAudio, unlockAudio } from './audio/ModemSoundscape.js';

mount(App, { target: document.getElementById('app')! });

// Browsers keep audio suspended until a gesture; unlock the shared context on the first one.
const unlock = (): void => {
  unlockAudio();
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(ev, unlock);
};
for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock);
window.addEventListener('pagehide', closeAudio);

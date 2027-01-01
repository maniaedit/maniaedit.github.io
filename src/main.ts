import './tokens.css';
import './style.css';
import './look.css';
import { App } from './app/app';
import { audio } from './app/audio';
import { log } from './app/log';

addEventListener('error', e => log.error('page', e.error ?? e.message));
addEventListener('unhandledrejection', e => log.error('promise', e.reason));

const app = new App();
// For the scripted tests in e2e/; the page itself never uses it.
Object.assign(window, { __app: app, __log: log, __audio: audio });

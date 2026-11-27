// Vercel entry point. Vercel serves the files in public/ itself and sends every
// other request (the API, live events, /anm, /demo) here, to the same handler
// that `node server/server.js` and Docker run.
export { handler as default } from '../server/server.js';

import { createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';

const app = createApp();
const port = getServerPort();
const server = createServer(app);
server.on('error', (err) => console.error(`Server error: ${err.stack ?? err}`));
server.listen(port);

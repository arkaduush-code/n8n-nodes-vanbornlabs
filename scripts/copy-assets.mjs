import { copyFile } from 'node:fs/promises';

// n8n-node build copies the icon but leaves out the node metadata file.
const codex = 'nodes/VanBornLabs/VanBornLabs.node.json';
await copyFile(codex, 'dist/' + codex);

import fs from 'node:fs';
import { defaultValues, parseSettings } from './settings.mjs';

export function readRuntimeValues() {
  const file = process.env.WEBAPP_USER_CONFIG_PATH;
  if (!file) return { ...defaultValues };
  const values = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid workbench user configuration');
  const selected = Object.fromEntries(Object.keys(defaultValues).map(key => [key, values[key] ?? defaultValues[key]]));
  parseSettings(selected);
  return selected;
}

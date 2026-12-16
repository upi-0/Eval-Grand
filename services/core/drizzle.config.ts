import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './dist/db/schema/index.js',
  out: './drizzle',
  schemaFilter: ['core', 'ai'],
  verbose: true,
  strict: true,
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://eval_grand:eval_grand_dev@localhost:5432/eval_grand',
  },
});

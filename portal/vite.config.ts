import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // トップ（アプリ一覧）、「アプリを作る」、「既存アプリをアップデートする」、「アプリを申請する」、管理画面の5ページ
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        create: resolve(import.meta.dirname, 'create/index.html'),
        // 公開中のアプリを変える（アップデート）申請書
        update: resolve(import.meta.dirname, 'update/index.html'),
        // 部内テストのあと、市民開発者が AI担当に申請するフォーム
        submit: resolve(import.meta.dirname, 'submit/index.html'),
        // 管理画面（管理者ロールだけが開ける。プログラムも assets/admin-*.js として管理者だけに配信）
        admin: resolve(import.meta.dirname, 'admin/index.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});

import { useEffect, useState, type FormEvent } from 'react';
import { loadSettings, type PortalSettings } from '../lib/settings';

/** 管理画面の「設定」：利用者登録の連絡先（AI担当・システムの転送用メールアドレス） */
export function SettingsSection() {
  const [settings, setSettings] = useState<PortalSettings | null | undefined>(undefined);
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    loadSettings().then((s) => {
      if (!alive) return;
      setSettings(s);
      setValue(s?.membersNoticeTo.split(',').join(', ') ?? '');
    });
    return () => {
      alive = false;
    };
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ membersNoticeTo: value }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<PortalSettings> & { error?: string };
      if (res.ok) {
        setValue(String(data.membersNoticeTo ?? '').split(',').filter(Boolean).join(', '));
        setMessage({ ok: true, text: '保存しました' });
      } else {
        setMessage({ ok: false, text: data.error ?? `保存できませんでした（${res.status}）` });
      }
    } catch {
      setMessage({ ok: false, text: '保存できませんでした。通信の状態を確認してください' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="create-card" aria-label="設定" onSubmit={save}>
      <h2>設定</h2>
      <label>
        利用者登録の連絡先（メールアドレス。カンマ区切りで5件まで）
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={!settings?.editable}
          placeholder="例：citizen-apps@midac.jp"
        />
      </label>
      <p className="hint">
        利用者を限るアプリの申請で、市民開発者が「AI担当に利用者を伝える」ときのメールの宛先になります（システムの転送用アドレスなど）。
      </p>
      {settings === null && <p className="field-error" role="alert">設定を読み込めませんでした</p>}
      {settings && !settings.editable && (
        <p className="hint">この環境（静的 Web アプリ）では変更できません。本番（App Service）の管理画面で変更するか、環境変数 MEMBERS_NOTICE_TO を設定してください。</p>
      )}
      {settings?.editable && (
        <button type="submit" className="primary" disabled={saving}>
          {saving ? '保存しています…' : '保存'}
        </button>
      )}
      {message && (
        <p className={message.ok ? 'done' : 'field-error'} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
    </form>
  );
}

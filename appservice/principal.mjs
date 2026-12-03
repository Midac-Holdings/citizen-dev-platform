// App Service の認証（Easy Auth）が付けるログイン情報を、Static Web Apps と同じ形に変換する。
// 基盤の API（api/src/lib）は Static Web Apps の形（x-ms-client-principal）を前提にしているため。
//
// Easy Auth は、利用者が送ってきた X-MS-CLIENT-PRINCIPAL ヘッダーを消して、本物だけを付け直す。
// ただし Easy Auth が無効だと偽装できるので、有効なとき（trust=true）だけ信用する。

const ROLE_CLAIMS = new Set(['roles', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role']);
const OID_CLAIMS = ['http://schemas.microsoft.com/identity/claims/objectidentifier', 'oid'];
const NAME_CLAIMS = ['preferred_username', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn', 'upn', 'name'];
// メールアドレスでロールを付けるときに照らし合わせる要求（サインイン名・メール）
const ADDRESS_CLAIMS = [
  'preferred_username',
  'upn',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn',
  'email',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
];
const ROLE_NAME = /^[a-z0-9_]+$/;
const RESERVED_ROLES = new Set(['anonymous', 'authenticated']);

/**
 * 環境変数 ROLE_MEMBERS を読む。メールアドレスごとに、付けるロールの一覧を返す。
 * 書き方：「ロール=メールアドレス,メールアドレス」を「;」か改行で区切って並べる
 *   例：hr_members=yamada@midac.jp,sato@midac.jp; ga_members=suzuki@midac.jp
 * 戻り値：{ members: Map<メールアドレス（小文字）, ロール[]>, errors: string[] }
 */
export function parseRoleMembers(value) {
  const members = new Map();
  const errors = [];
  for (const entry of String(value ?? '').split(/[;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = entry.match(/^([^=:：＝]+)[=:：＝](.*)$/);
    const role = m?.[1].trim();
    if (!m || !ROLE_NAME.test(role) || RESERVED_ROLES.has(role)) {
      errors.push(`「${entry.slice(0, 40)}」は「ロール=メールアドレス,…」の形で書いてください（ロールは半角英小文字・数字・_）`);
      continue;
    }
    for (const address of m[2].split(/[,、\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
        errors.push(`${role} の「${address.slice(0, 60)}」はメールアドレスではありません`);
        continue;
      }
      const roles = members.get(address) ?? [];
      if (!roles.includes(role)) roles.push(role);
      members.set(address, roles);
    }
  }
  return { members, errors };
}

const header = (headers, name) => {
  const v = headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/**
 * リクエストのヘッダーから、Static Web Apps と同じ形のログイン情報を作る。ログインしていなければ null。
 * { identityProvider, userId, userDetails, userRoles: ['anonymous', 'authenticated', ...アプリ ロール] }
 */
export function principalFromEasyAuth(headers, { trust, roleMembers = null }) {
  if (!trust) return null;
  const raw = header(headers, 'x-ms-client-principal');
  if (!raw) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    return null;
  }
  const claims = Array.isArray(p?.claims) ? p.claims : [];
  const roleTyp = p?.role_typ;
  const find = (types) => types.map((t) => claims.find((c) => c?.typ === t)?.val).find(Boolean);
  const roles = claims
    .filter((c) => (ROLE_CLAIMS.has(c?.typ) || (roleTyp && c?.typ === roleTyp)) && typeof c.val === 'string')
    .map((c) => c.val)
    .filter((r) => ROLE_NAME.test(r) && r !== 'anonymous');
  const userId = header(headers, 'x-ms-client-principal-id') || find(OID_CLAIMS);
  if (!userId) return null;
  const userDetails = header(headers, 'x-ms-client-principal-name') || find(NAME_CLAIMS) || userId;
  // 環境変数 ROLE_MEMBERS で、メールアドレスにロールを付ける（Entra のアプリ ロールと合わせて使える）
  if (roleMembers?.size) {
    const addresses = new Set([userDetails, ...claims.filter((c) => ADDRESS_CLAIMS.includes(c?.typ)).map((c) => c.val)].map((a) => String(a ?? '').toLowerCase()));
    for (const a of addresses) roles.push(...(roleMembers.get(a) ?? []));
  }
  return {
    identityProvider: 'aad',
    userId,
    userDetails,
    userRoles: ['anonymous', 'authenticated', ...new Set(roles)],
  };
}

/** API（api/src/lib）に渡す形（Static Web Apps の x-ms-client-principal と同じ base64） */
export function toSwaHeader(principal) {
  return principal ? Buffer.from(JSON.stringify(principal), 'utf8').toString('base64') : null;
}

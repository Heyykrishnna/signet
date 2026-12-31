import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../apps/auth-api/src/', import.meta.url));
const target = new URL('../docs/guides/api.md', import.meta.url);
const files = new Map(readdirSync(root, { recursive: true })
  .filter(name => name.endsWith('.rs'))
  .map(name => [name, readFileSync(join(root, name), 'utf8')]));
const routes = name => files.get('routes/' + name + '.rs');
const control = routes('control');
const slice = (from, to) => control.slice(control.indexOf(from), to ? control.indexOf(to) : undefined);
const sections = [
  ['Discovery and status', '', routes('health') + routes('mod').split('pub fn metrics_router')[0]],
  ['Hosted login and OIDC', '/oauth2', routes('oidc')],
  ['Client API', '/v1/client', slice('pub fn client_v1_routes', 'pub fn backend_v1_routes')],
  ['Backend API', '/v1/backend', slice('pub fn backend_v1_routes')],
  ['Developer authentication', '/v1/control', slice('pub fn control_routes', 'let security_mutations')],
  ['Developer security', '/v1/control/auth/security', slice('let security_mutations', 'let credential_mutation_routes')],
  ['Workspace and app management', '/v1/control', slice('let credential_mutation_routes', 'pub fn client_v1_routes')],
  ['Classic authentication', '/auth', routes('auth')],
  ['Classic users', '/users', routes('users')],
  ['Classic security', '/users/security', routes('account_security')],
  ['Classic sessions', '/sessions', routes('sessions')]
];

function schema(name, source) {
  const pattern = new RegExp('struct ' + name + ' \\{([\\s\\S]*?)\\n\\}');
  const body = source.match(pattern)?.[1] ?? [...files.values()].find(s => pattern.test(s))?.match(pattern)[1];
  if (!body) return '`' + name + '`';
  return [...body.matchAll(/^ +(?:pub(?:\(crate\))? )?(\w+): (.+),$/gm)]
    .map(([, key, type]) => '`' + key + (type.startsWith('Option<') ? '?' : '') + ': ' + type.replace(/^Option<(.+)>$/, '$1') + '`').join(', ') || '`' + name + '`';
}

function describe(handler, permission) {
  const parts = handler.replace(/^(crate::)?handlers::/, '').replace(/^h::/, 'account_security::').replace(/^security::/, 'developer_security::').split('::');
  const name = parts.pop();
  const file = 'handlers/' + parts.join('/') + '.rs';
  const source = files.get(file);
  const fn = source?.split('async fn ' + name + '(')[1]?.split('\n}')[0];
  if (!fn) throw Error(handler);
  const signature = fn.split('->')[0];
  const access = ['AuthenticatedClientUser','PublishableKeyTenant','SecretKeyAuth','AuthenticatedDeveloper','AuthenticatedUser'].find(type => signature.includes(type));
  const checks = [...fn.matchAll(/require_(?:permission|scope)\("([^"]+)"/g)].map(m => m[1]);
  const inputs = [...signature.matchAll(/\b(Query|Json|Form)<([\w:]+)>/g)].map(([, mode, type]) => [mode, type.split('::').pop()]);
  const body = fn.match(/req: (\w+) = (?:if body|parse_form_or_json)/);
  if (body) inputs.push(['Form or JSON', body[1]]);
  const output = fn.match(/-> Result<Json<(.+)>, AppError>/)?.[1];
  return [
    access && 'Guard `' + access + '`',
    permission && 'Permission `' + permission + '`',
    checks.length && 'Checks ' + checks.map(check => '`' + check + '`').join(', '),
    ...inputs.map(([mode,type]) => mode + ' — ' + schema(type,source)),
    output && 'JSON response `' + output + '`',
    'Source `' + file + ' → ' + name + '`'
  ].filter(Boolean).map(item => '- ' + item).join('\n');
}

const pages = sections.map(([title, prefix, source]) => {
  const entries = [];
  for (const [, path, block] of source.matchAll(/\.route\(\s*"([^"]+)"\s*,([\s\S]*?)(?=\.route\(|\.layer\(|\.merge\(|\.nest\(|$)/g)) {
    for (const [,method,handler] of block.matchAll(/\b(get|post|patch|put|delete)\(\s*([\w:]+)/g)) {
      const url = (prefix + path).replace(/\/$/, '');
      const permission = block.match(/require_permission\(Permission::(\w+)/)?.[1];
      entries.push('### ' + method.toUpperCase() + ' ' + url + '\n\n' + describe(handler,permission));
    }
  }
  if (!entries.length) throw Error(title);
  return '## ' + title + '\n\n' + entries.join('\n\n');
});
const markdown = readFileSync(new URL('./api-intro.md',import.meta.url),'utf8').trimEnd() + '\n\n' + pages.join('\n\n') + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== markdown) throw Error('Run node scripts/docs-api.mjs to refresh the HTTP reference');
} else writeFileSync(target,markdown);

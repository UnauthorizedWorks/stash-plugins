import { pluginId } from './stash';

export async function gql(query: string, variables: any = {}, signal?: AbortSignal) {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch((): null => null);
  if (!res.ok || !body || body.errors?.length) {
    const message =
      body?.errors?.map((e: any) => e.message).join('; ') || `Stash request failed (${res.status})`;
    throw Object.assign(new Error(message), { status: res.ok ? undefined : res.status });
  }
  return body.data;
}

export async function operation(args: any, signal?: AbortSignal) {
  const data = await gql(
    `mutation($args:Map!){runPluginOperation(plugin_id:"${pluginId}",args:$args)}`,
    { args },
    signal,
  );
  const raw = data?.runPluginOperation;
  const result = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (result?.error) throw new Error(result.error);
  return result;
}

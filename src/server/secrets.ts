export const SECRET_PLACEHOLDER = '[secret]'

function toFormEncoding(value: string): string {
  return new URLSearchParams({ value }).toString().slice('value='.length)
}

export function removeSecrets(text: string, secrets: readonly string[]): string {
  // A link or a quoted request body holds a secret in an encoded form.
  const values = secrets
    .flatMap((secret) => [secret, encodeURIComponent(secret), toFormEncoding(secret)])
    .filter((value) => value !== '')
  // The longest value goes first, so that a secret that contains a shorter secret leaves no rest.
  values.sort((first, second) => second.length - first.length)
  return values.reduce((cleaned, value) => cleaned.replaceAll(value, SECRET_PLACEHOLDER), text)
}

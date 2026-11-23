export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function request<T>(
  path: string,
  { token, body, signal }: { token?: string; body?: object; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ?? AbortSignal.timeout(5000),
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') {
      throw new ApiError('El panel tardó demasiado en responder.', 0)
    }
    throw new ApiError('No se pudo conectar con el servidor del panel.', 0)
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    throw new ApiError(result?.message ?? `El servidor respondió HTTP ${response.status}.`, response.status)
  }
  return response.status === 204 ? undefined as T : response.json()
}

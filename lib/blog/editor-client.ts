export class BlogApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public unknown = false,
    public notSaved = false,
  ) {
    super(message);
  }
}
/** All admin requests, including research and generation, go through this boundary. */
export async function blogRequest<T>(
  key: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(110000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new BlogApiError(
      "Ответ не получен. Черновик сохранён. Для публикации сначала проверьте результат операции.",
      0,
      true,
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new BlogApiError(
      "Сервер вернул неполный ответ",
      response.status,
      true,
    );
  }
  if (!response.ok)
    throw new BlogApiError(
      data.error || "Запрос не выполнен",
      response.status,
      data.unknown === true,
      data.notSaved === true,
    );
  return data as T;
}

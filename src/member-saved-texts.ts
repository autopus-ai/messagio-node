import { MemberTransport } from "./member-transport.js";
import { MsgmcpError } from "./errors.js";
import { cursor, exact, version } from "./member-projections.js";
import { queryString, limitOf } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";

// The declared bounds of the saved-text routes (R06-R10). They are the server's, restated here
// only so an obviously invalid request is refused before it is sent; nothing is defaulted.
const nameBytes = 64;
const contentBytes = 2000;
const mediaCount = 1;
const mediaBytes = 128;
const listLimit = 100;
const cursorLength = 512;
const savedTextTypes = ["SMS", "LMS", "MMS", "AUTO"] as const;

export type SavedTextType = (typeof savedTextTypes)[number];

export interface SavedTextCreateInput {
  name: string;
  requested_type: SavedTextType;
  content: string;
  media?: readonly string[];
}
// Update is a partial change guarded by compare-and-set: the expected version is the caller's,
// never discovered by a read-modify-write here.
export interface SavedTextUpdateInput {
  expected_version: number;
  name?: string;
  requested_type?: SavedTextType;
  content?: string;
  media?: readonly string[];
}
export interface SavedTextDeleteInput {
  expected_version: number;
}
export interface SavedTextQuery {
  limit?: number;
  cursor?: string;
}
export interface SavedText {
  saved_text_id: string;
  name: string;
  requested_type: SavedTextType;
  content: string;
  version: number;
  // The route reports an absent media attachment as null rather than as an empty list, so the
  // projection carries that distinction instead of flattening it.
  media: readonly string[] | null;
  replayed?: boolean;
}
export interface SavedTextPage {
  saved_texts: readonly SavedText[];
  next_cursor?: string;
}

const utf8 = new TextEncoder();
const bounded = (value: unknown, maximum: number): value is string =>
  typeof value === "string" &&
  value.isWellFormed() &&
  value.length > 0 &&
  utf8.encode(value).length <= maximum;
const savedTextType = (value: unknown): value is SavedTextType =>
  typeof value === "string" &&
  (savedTextTypes as readonly string[]).includes(value);

function mediaList(value: unknown): readonly string[] {
  check(Array.isArray(value) && value.length <= mediaCount);
  for (const asset of value as readonly unknown[])
    check(visible(asset, mediaBytes));
  return value as readonly string[];
}

function savedText(value: unknown): SavedText {
  const view = exact(
    value,
    ["saved_text_id", "name", "requested_type", "content", "version", "media"],
    ["replayed"],
  );
  const assets = view.media === null ? [] : view.media;
  if (
    !visible(view.saved_text_id, mediaBytes) ||
    !bounded(view.name, nameBytes) ||
    !savedTextType(view.requested_type) ||
    !bounded(view.content, contentBytes) ||
    !version(view.version) ||
    !Array.isArray(assets) ||
    assets.length > mediaCount ||
    !(assets as readonly unknown[]).every((asset) =>
      visible(asset, mediaBytes),
    ) ||
    (view.replayed !== undefined && typeof view.replayed !== "boolean")
  )
    throw new MsgmcpError("protocol");
  const projected: SavedText = {
    saved_text_id: view.saved_text_id,
    name: view.name,
    requested_type: view.requested_type,
    content: view.content,
    version: view.version,
    media: view.media === null ? null : (assets as readonly string[]),
  };
  if (view.replayed !== undefined) projected.replayed = view.replayed;
  return projected;
}

function savedTextPage(value: unknown): SavedTextPage {
  const view = exact(value, ["saved_texts"], ["next_cursor"]);
  if (!Array.isArray(view.saved_texts)) throw new MsgmcpError("protocol");
  const items = (view.saved_texts as readonly unknown[]).map(savedText);
  const page: SavedTextPage = { saved_texts: items };
  if (view.next_cursor !== undefined) {
    if (!cursor(view.next_cursor)) throw new MsgmcpError("protocol");
    page.next_cursor = view.next_cursor;
  }
  return page;
}

function mutationBody(
  input: SavedTextCreateInput | SavedTextUpdateInput,
  patch: boolean,
): string {
  check(!!input && typeof input === "object" && !Array.isArray(input));
  const allowed = patch
    ? ["expected_version", "name", "requested_type", "content", "media"]
    : ["name", "requested_type", "content", "media"];
  const keys = Object.keys(input);
  check(keys.every((key) => allowed.includes(key)));
  const body: Record<string, unknown> = {};
  if (patch) {
    const update = input as SavedTextUpdateInput;
    check(version(update.expected_version));
    body.expected_version = update.expected_version;
  }
  const candidate = input as SavedTextUpdateInput;
  if (!patch || candidate.name !== undefined) {
    check(bounded(candidate.name, nameBytes));
    body.name = candidate.name;
  }
  if (!patch || candidate.requested_type !== undefined) {
    check(savedTextType(candidate.requested_type));
    body.requested_type = candidate.requested_type;
  }
  if (!patch || candidate.content !== undefined) {
    check(bounded(candidate.content, contentBytes));
    body.content = candidate.content;
  }
  if (candidate.media !== undefined)
    body.media = mediaList(candidate.media).map((asset) => ({
      asset_id: asset,
    }));
  // A patch that changes nothing is refused by the route, so it is refused here too.
  if (patch) check(Object.keys(body).length > 1);
  return JSON.stringify(body);
}

// MemberSavedTexts speaks the workspace saved-text routes R06-R10. Every mutation carries the
// caller's idempotency key, both compare-and-set routes carry the caller's expected version,
// and the declared 204 on delete returns nothing.
export class MemberSavedTexts {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async create(
    input: SavedTextCreateInput,
    options: SendOptions,
  ): Promise<SavedText> {
    // All three saved-text mutations declare Idempotency-Key, so presence is asserted here.
    check(visible(options?.idempotencyKey, 128));
    return savedText(
      await this.#transport.request(
        this.#collection(),
        "POST",
        201,
        options,
        mutationBody(input, false),
        options?.idempotencyKey,
      ),
    );
  }
  async list(
    query: SavedTextQuery = {},
    options: RequestOptions = {},
  ): Promise<SavedTextPage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) => key === "limit" || key === "cursor"),
    );
    if (query.cursor !== undefined)
      check(cursor(query.cursor) && query.cursor.length <= cursorLength);
    const suffix = queryString({
      cursor: query.cursor,
      limit: limitOf(query.limit, listLimit),
    });
    return savedTextPage(
      await this.#transport.request(
        this.#collection() + suffix,
        "GET",
        200,
        options,
      ),
    );
  }
  async get(
    savedTextID: string,
    options: RequestOptions = {},
  ): Promise<SavedText> {
    return savedText(
      await this.#transport.request(
        this.#item(savedTextID),
        "GET",
        200,
        options,
      ),
    );
  }
  async update(
    savedTextID: string,
    input: SavedTextUpdateInput,
    options: SendOptions,
  ): Promise<SavedText> {
    check(visible(options?.idempotencyKey, 128));
    return savedText(
      await this.#transport.request(
        this.#item(savedTextID),
        "PATCH",
        200,
        options,
        mutationBody(input, true),
        options?.idempotencyKey,
      ),
    );
  }
  // Delete declares its expected version as a query parameter rather than a body, and answers
  // with the declared 204.
  async remove(
    savedTextID: string,
    input: SavedTextDeleteInput,
    options: SendOptions,
  ): Promise<void> {
    check(visible(options?.idempotencyKey, 128));
    check(
      !!input &&
        typeof input === "object" &&
        Object.keys(input).length === 1 &&
        version(input.expected_version),
    );
    await this.#transport.request(
      this.#item(savedTextID) +
        queryString({ expected_version: input.expected_version }),
      "DELETE",
      204,
      options,
      undefined,
      options?.idempotencyKey,
    );
  }
  #collection(): string {
    return this.#transport.v1("/saved-texts");
  }
  #item(savedTextID: string): string {
    return this.#collection() + "/" + segment(savedTextID);
  }
}

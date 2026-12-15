import {
  advertisingCompliance,
  exact,
  identifier,
} from "./member-projections.js";
import { count, fail, flag, required, rows, text } from "./member-kakao-catalog-shape.js";
import { RCS_STATISTIC_DATE } from "./member-rcs-admin-types.js";
import type {
  RcsBlockCall,
  RcsChatbot,
  RcsChatbotAvailability,
  RcsChatbotPage,
  RcsChatbotService,
  RcsChatbotState,
  RcsLayout,
  RcsLayoutComponent,
  RcsLayoutSlot,
  RcsLayoutSurface,
  RcsStatisticKind,
  RcsStatisticPage,
  RcsStatisticReaction,
  RcsStatisticRow,
  RcsTemplateFallback,
  RcsTemplateFallbackPage,
} from "./member-rcs-admin-types.js";

// Projections for head 73. Every one refuses rather than reinterprets: an answer this client
// cannot describe completely is a protocol failure.

/**
 * Our eleven-state vocabulary. It is a superset of the provider's seven: the four update-phase
 * values and UNKNOWN are states we persist and the provider never reports. A status outside the
 * set is refused, never coerced to UNKNOWN, because coercing would record a chatbot as having
 * no state when the provider stated one nobody understood.
 */
export const rcsChatbotStates: Record<string, true> = {
  UNKNOWN: true,
  저장: true,
  승인대기: true,
  검수시작: true,
  승인: true,
  반려: true,
  검수완료: true,
  "승인대기(수정)": true,
  "검수시작(수정)": true,
  "반려(수정)": true,
  "검수완료(수정)": true,
};
/** The seven the provider itself reports, stated so the superset is visible and checkable. */
export const rcsProviderChatbotStates: Record<string, true> = {
  저장: true,
  승인대기: true,
  검수시작: true,
  승인: true,
  반려: true,
  검수완료: true,
  "검수완료(수정)": true,
};
const availabilities: Record<string, true> = {
  NOT_REGISTERED: true,
  REGISTERED_TO_US: true,
  REGISTERED_ELSEWHERE: true,
};
const services: Record<string, true> = { a2p: true, chat: true };
export const rcsMessageTypes: Record<string, true> = { SMS: true, LMS: true, MMS: true };
export const rcsLayoutSlots: Record<string, true> = {
  HEADER: true,
  BODY: true,
  FOOTER: true,
};
export const rcsStatisticKinds: Record<string, true> = {
  DELIVERY: true,
  BUTTON_CLICK: true,
  MENU_CLICK: true,
  PROFILE_EXPOSURE: true,
};
const reactions: Record<string, true> = {
  button: true,
  chipList: true,
  image: true,
  NA: true,
};
const optionalText = (value: unknown): string | undefined =>
  value === undefined ? undefined : required(value);

export function rcsChatbot(value: unknown, brandID: string): RcsChatbot {
  const row = exact(
    value,
    ["id", "brand_id", "state", "service"],
    [
      "name",
      "description",
      "approval_reason",
      "register_date",
      "update_date",
      "approval_date",
    ],
  );
  if (row.brand_id !== brandID) fail();
  const state =
    text(row.state) && rcsChatbotStates[row.state]
      ? (row.state as RcsChatbotState)
      : fail();
  const optional: Record<string, string> = {};
  for (const key of [
    "name",
    "description",
    "approval_reason",
    "register_date",
    "update_date",
    "approval_date",
  ] as const) {
    const carried = optionalText(row[key]);
    if (carried !== undefined) optional[key] = carried;
  }
  return {
    id: identifier(row.id) ? row.id : fail(),
    brand_id: brandID,
    state,
    service:
      text(row.service) && services[row.service]
        ? (row.service as RcsChatbotService)
        : fail(),
    ...optional,
  };
}

export function rcsChatbotPage(value: unknown, brandID: string): RcsChatbotPage {
  const row = exact(value, ["chatbots", "offset", "limit", "total"]);
  const chatbots = rows(row.chatbots).map((entry) => rcsChatbot(entry, brandID));
  const total = count(row.total);
  if (total < chatbots.length) fail();
  return {
    chatbots,
    offset: count(row.offset),
    limit: count(row.limit),
    total,
  };
}

export function rcsChatbotList(value: unknown, brandID: string): readonly RcsChatbot[] {
  const row = exact(value, ["chatbots"]);
  return rows(row.chatbots).map((entry) => rcsChatbot(entry, brandID));
}

export function rcsAvailability(value: unknown): RcsChatbotAvailability {
  const row = exact(value, ["availability"]);
  return text(row.availability) && availabilities[row.availability]
    ? (row.availability as RcsChatbotAvailability)
    : fail();
}

function blockCall(value: unknown): RcsBlockCall {
  const row = exact(value, ["number_of_080", "pin_number"]);
  return {
    number_of_080: required(row.number_of_080),
    pin_number: required(row.pin_number),
  };
}

export function rcsFallback(value: unknown, brandID: string): RcsTemplateFallback {
  const row = exact(
    value,
    [
      "brand_id",
      "messagebase_id",
      "message_type",
      "from",
      "message",
      "advertiser_name",
      "block_call",
      // The computed label state rides every fallback read. It is the server's judgement of
      // the same three elements Kakao is judged by, and it is never derived here.
      "advertising_compliance",
    ],
    ["title", "images", "is_ad"],
  );
  if (row.brand_id !== brandID) fail();
  const type = text(row.message_type) && rcsMessageTypes[row.message_type]
    ? (row.message_type as "SMS" | "LMS" | "MMS")
    : fail();
  const images = row.images === undefined ? undefined : rows(row.images).map(required);
  // Images belong to the MMS fallback alone and the provider carries at most three.
  if (images !== undefined && images.length > 0 && (type !== "MMS" || images.length > 3))
    fail();
  const flagged = row.is_ad === undefined ? undefined : flag(row.is_ad);
  const title = optionalText(row.title);
  // A title is a long-message field; an SMS fallback carrying one is not a row we can describe.
  if (title !== undefined && type === "SMS") fail();
  return {
    brand_id: brandID,
    messagebase_id: identifier(row.messagebase_id) ? row.messagebase_id : fail(),
    message_type: type,
    from: required(row.from),
    ...(title === undefined ? {} : { title }),
    message: required(row.message),
    ...(images === undefined ? {} : { images }),
    advertiser_name: required(row.advertiser_name),
    block_call: blockCall(row.block_call),
    ...(flagged === undefined ? {} : { is_ad: flagged }),
    advertising_compliance: advertisingCompliance(row.advertising_compliance),
    // Fail-closed: an absent flag means the send is advertising.
    advertising: flagged !== false,
  };
}

export function rcsFallbackPage(value: unknown, brandID: string): RcsTemplateFallbackPage {
  const row = exact(value, ["fallbacks", "offset", "limit", "total"]);
  const fallbacks = rows(row.fallbacks).map((entry) => rcsFallback(entry, brandID));
  const total = count(row.total);
  if (total < fallbacks.length) fail();
  return {
    fallbacks,
    offset: count(row.offset),
    limit: count(row.limit),
    total,
  };
}

function layoutComponent(value: unknown): RcsLayoutComponent {
  const row = exact(value, ["component_id", "slot", "button"], ["group_component_id"]);
  return {
    component_id: required(row.component_id),
    ...(row.group_component_id === undefined
      ? {}
      : { group_component_id: required(row.group_component_id) }),
    slot:
      text(row.slot) && rcsLayoutSlots[row.slot] ? (row.slot as RcsLayoutSlot) : fail(),
    button: flag(row.button),
  };
}

export function rcsLayout(value: unknown): RcsLayout {
  const row = exact(value, ["product_code", "name", "components", "in_use"], ["layout_id"]);
  const components = rows(row.components).map(layoutComponent);
  if (components.length < 1 || components.length > 64) fail();
  return {
    ...(row.layout_id === undefined ? {} : { layout_id: required(row.layout_id) }),
    product_code: required(row.product_code),
    name: required(row.name),
    components,
    in_use: flag(row.in_use),
  };
}

export function rcsLayoutSurface(value: unknown): RcsLayoutSurface {
  const row = exact(value, ["layouts", "rules_fetched"]);
  return {
    layouts: rows(row.layouts).map(rcsLayout),
    // The inert-validation state is read from the answer, never inferred from a saved layout.
    rules_fetched: flag(row.rules_fetched),
  };
}

function statisticRow(value: unknown, brandID: string): RcsStatisticRow {
  const row = exact(
    value,
    ["stat_date", "brand_id", "messagebase_id", "card_number"],
    [
      "chatbot_id",
      "group_id",
      "reaction_type",
      "delivered_count",
      "displayed_count",
      "click_count",
    ],
  );
  if (row.brand_id !== brandID) fail();
  const date = required(row.stat_date);
  if (!RCS_STATISTIC_DATE.test(date)) fail();
  const counters: Record<string, number> = {};
  for (const key of ["delivered_count", "displayed_count", "click_count"] as const)
    if (row[key] !== undefined) counters[key] = count(row[key]);
  return {
    stat_date: date,
    brand_id: brandID,
    ...(row.chatbot_id === undefined ? {} : { chatbot_id: required(row.chatbot_id) }),
    ...(row.group_id === undefined ? {} : { group_id: required(row.group_id) }),
    // The unidentified-template sentinel NA and the unidentified-card sentinel 0 are carried
    // exactly as the provider stated them: rewriting either would turn "could not tell" into
    // "there was none", which is a different and false statement.
    messagebase_id: required(row.messagebase_id),
    ...(row.reaction_type === undefined
      ? {}
      : {
          reaction_type:
            text(row.reaction_type) && reactions[row.reaction_type]
              ? (row.reaction_type as RcsStatisticReaction)
              : fail(),
        }),
    card_number: count(row.card_number),
    ...counters,
  };
}

export function rcsStatisticPage(value: unknown, brandID: string): RcsStatisticPage {
  const row = exact(value, ["kind", "rows"]);
  return {
    kind:
      text(row.kind) && rcsStatisticKinds[row.kind]
        ? (row.kind as RcsStatisticKind)
        : fail(),
    rows: rows(row.rows).map((entry) => statisticRow(entry, brandID)),
  };
}

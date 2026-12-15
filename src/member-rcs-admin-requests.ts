import { check } from "./validation.js";
import { rcsLayoutSlots, rcsMessageTypes } from "./member-rcs-admin-projections.js";
import type {
  RcsChatbotForm,
  RcsLayoutInput,
  RcsTemplateFallbackInput,
} from "./member-rcs-admin-types.js";

// Request builders for head 73. Each states exactly the members the route declares: an omitted
// optional member stays omitted, so no business value is invented on the way out.

const menuTypes: Record<string, true> = { MENU: true, ITEM: true };
const actionTypes: Record<string, true> = {
  NONE: true,
  URL: true,
  DIAL: true,
  MAP: true,
  CALENDAR: true,
  COMPOSE: true,
  CLIPBOARD: true,
  POSTBACK: true,
};
const replyModes: Record<string, true> = { NONE: true, AUTO: true, AGENT: true };
const unsubscribe = /^080[0-9]{4,13}$/;
const pin = /^[0-9]{4,12}$/;
const fallbackFrom = /^[0-9]{8,16}$/;

// The chatbot form. The menu depth and node ceilings are operator configuration, so only the
// closed value sets and the declared node shape are checked here.
export function chatbotBody(form: RcsChatbotForm): Record<string, unknown> {
  check(!!form && typeof form === "object" && !Array.isArray(form));
  check(!!form.service && !!replyModes[form.reply_mode]);
  check(form.service === "a2p" || form.service === "chat");
  check(typeof form.name === "string" && form.name.length > 0);
  const body: Record<string, unknown> = {
    service: form.service,
    name: form.name,
    reply_mode: form.reply_mode,
  };
  for (const key of [
    "description",
    "agency_id",
    "webhook_url",
    "profile_media_url",
    "background_media_url",
  ] as const)
    if (form[key] !== undefined) {
      check(typeof form[key] === "string" && (form[key] as string).length > 0);
      body[key] = form[key];
    }
  for (const key of ["display_enabled", "input_enabled", "safety_checked"] as const)
    if (form[key] !== undefined) {
      check(typeof form[key] === "boolean");
      body[key] = form[key];
    }
  if (form.menu !== undefined) {
    check(Array.isArray(form.menu) && form.menu.length > 0);
    body.menu = form.menu.map((node) => {
      check(!!node && typeof node === "object");
      check(typeof node.postback_id === "string" && node.postback_id.length > 0);
      check(!!menuTypes[node.type] && !!actionTypes[node.action_type]);
      check(typeof node.title === "string" && node.title.length > 0);
      check(Number.isInteger(node.order) && node.order >= 0 && node.order <= 99);
      return {
        postback_id: node.postback_id,
        ...(node.parent_id === undefined ? {} : { parent_id: node.parent_id }),
        type: node.type,
        title: node.title,
        order: node.order,
        action_type: node.action_type,
        ...(node.action_value === undefined ? {} : { action_value: node.action_value }),
      };
    });
  }
  return body;
}

// The fallback payload. Unlike the Kakao equivalent the advertiser name and both halves of the
// unsubscribe pair are required, and that asymmetry is the provider's, not an oversight.
export function fallbackBody(input: RcsTemplateFallbackInput): Record<string, unknown> {
  check(!!input && typeof input === "object" && !Array.isArray(input));
  check(!!rcsMessageTypes[input.message_type]);
  check(typeof input.from === "string" && fallbackFrom.test(input.from));
  check(typeof input.message === "string" && input.message.length > 0);
  check(typeof input.advertiser_name === "string" && input.advertiser_name.length > 0);
  check(!!input.block_call && typeof input.block_call === "object");
  check(unsubscribe.test(input.block_call.number_of_080));
  check(pin.test(input.block_call.pin_number));
  const body: Record<string, unknown> = {
    message_type: input.message_type,
    from: input.from,
    message: input.message,
    advertiser_name: input.advertiser_name,
    block_call: {
      number_of_080: input.block_call.number_of_080,
      pin_number: input.block_call.pin_number,
    },
  };
  if (input.title !== undefined) {
    // A title is a long-message field: an SMS fallback cannot carry one.
    check(typeof input.title === "string" && input.title.length > 0);
    check(input.message_type !== "SMS");
    body.title = input.title;
  }
  if (input.images !== undefined) {
    check(input.message_type === "MMS" && Array.isArray(input.images));
    check(input.images.length > 0 && input.images.length <= 3);
    for (const image of input.images) check(typeof image === "string" && image.length > 0);
    body.images = [...input.images];
  }
  // An omitted flag travels omitted. The server's decision is fail-closed, so omitting it
  // means advertising; substituting a value here would hide which the caller chose.
  if (input.is_ad !== undefined) {
    check(typeof input.is_ad === "boolean");
    body.is_ad = input.is_ad;
  }
  return body;
}

export function layoutBody(input: RcsLayoutInput): Record<string, unknown> {
  check(!!input && typeof input === "object" && !Array.isArray(input));
  check(typeof input.product_code === "string" && input.product_code.length > 0);
  check(typeof input.name === "string" && input.name.length > 0);
  check(typeof input.in_use === "boolean");
  check(Array.isArray(input.components));
  check(input.components.length >= 1 && input.components.length <= 64);
  return {
    product_code: input.product_code,
    name: input.name,
    components: input.components.map((component) => {
      check(!!component && typeof component === "object");
      check(typeof component.component_id === "string" && component.component_id.length > 0);
      check(!!rcsLayoutSlots[component.slot] && typeof component.button === "boolean");
      return {
        component_id: component.component_id,
        ...(component.group_component_id === undefined
          ? {}
          : { group_component_id: component.group_component_id }),
        slot: component.slot,
        button: component.button,
      };
    }),
    in_use: input.in_use,
  };
}

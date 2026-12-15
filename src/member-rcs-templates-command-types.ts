import { exact } from "./member-projections.js";
import {
  rcsBrandID,
  rcsCount,
  rcsDigest,
  rcsFail,
  rcsFailures,
  rcsOperations,
  rcsPathID,
  rcsPick,
  rcsProviderID,
  rcsTemplateID,
  rcsText,
} from "./member-rcs-templates-types.js";
import type {
  RcsTemplateFailure,
  RcsTemplateFileReference,
  RcsTemplateOpaqueObject,
  RcsTemplateOperation,
  RcsTemplateTarget,
} from "./member-rcs-templates-types.js";

// An attempt outcome is durable evidence. UNKNOWN is surfaced as UNKNOWN: the client never
// polls, retries or upgrades it into a success or a failure.
export interface RcsTemplateAttempt {
  readonly attempt_id: string;
  readonly status: "UNKNOWN" | "REJECTED" | "SUCCEEDED";
  readonly operation: RcsTemplateOperation;
  readonly brand_id: string;
  readonly messagebase_ids: readonly string[];
  readonly replayed: boolean;
  readonly failure?: RcsTemplateFailure;
}
export interface RcsTemplateFileBinding {
  readonly id: string;
  readonly brand_id: string;
  readonly provider_file_id: string;
  readonly digest: string;
  readonly mime: "image/jpeg" | "image/png";
  readonly byte_count: number;
  readonly width: number;
  readonly height: number;
  readonly file_name: string;
  readonly status: "BOUND" | "RETIRED";
  readonly remote_deletion_claimed: boolean;
}

export function rcsAttempt(
  value: unknown,
  brand: string,
  admits: { rejected: boolean; replayed: boolean },
): RcsTemplateAttempt {
  const row = exact(
    value,
    ["attempt_id", "status", "operation", "brand_id", "messagebase_ids", "replayed"],
    ["failure"],
  );
  const operation = rcsPick<string>(rcsOperations, row.operation);
  if (
    !rcsPathID.test(String(row.attempt_id)) ||
    row.brand_id !== brand ||
    typeof row.replayed !== "boolean" ||
    (admits.replayed && row.replayed !== true) ||
    !Array.isArray(row.messagebase_ids)
  )
    rcsFail();
  const ids = row.messagebase_ids as unknown[];
  if (row.status === "SUCCEEDED") {
    const most = operation === "create_v1" ? 1000 : 1;
    if (ids.length < 1 || ids.length > most || row.failure !== undefined) rcsFail();
    if (new Set(ids as string[]).size !== ids.length) rcsFail();
    for (const id of ids) if (!rcsTemplateID.test(String(id))) rcsFail();
  } else if (row.status === "UNKNOWN") {
    if (ids.length !== 0 || row.failure !== undefined) rcsFail();
  } else if (row.status === "REJECTED" && admits.rejected) {
    if (ids.length !== 0) rcsFail();
    rcsPick(rcsFailures, row.failure);
  } else rcsFail();
  return row as unknown as RcsTemplateAttempt;
}
export function rcsBinding(
  value: unknown,
  brand: string,
  id: string,
  retired: boolean,
): RcsTemplateFileBinding {
  const row = exact(value, [
    "id", "brand_id", "provider_file_id", "digest", "mime", "byte_count", "width", "height",
    "file_name", "status", "remote_deletion_claimed",
  ]);
  if (
    row.id !== id ||
    !rcsPathID.test(String(row.id)) ||
    !rcsBrandID.test(String(row.brand_id)) ||
    row.brand_id !== brand ||
    !rcsProviderID.test(String(row.provider_file_id)) ||
    !rcsDigest.test(String(row.digest)) ||
    (row.mime !== "image/jpeg" && row.mime !== "image/png") ||
    !rcsCount(row.byte_count, 20971520, 1) ||
    !rcsCount(row.width, 16384, 1) ||
    !rcsCount(row.height, 16384, 1) ||
    !rcsText(row.file_name, 255) ||
    (row.status !== "BOUND" && row.status !== "RETIRED") ||
    typeof row.remote_deletion_claimed !== "boolean" ||
    // A retirement is local only: it never claims remote provider deletion.
    (retired && (row.status !== "RETIRED" || row.remote_deletion_claimed !== false))
  )
    rcsFail();
  return row as unknown as RcsTemplateFileBinding;
}

// Closed V2 command body arms (RTM08 create_v2 / update_v2). Each arm is exactly one of the
// contract's oneOf shapes; no provider field and no retry control is accepted.
export interface RcsTemplateTextDecoration {
  readonly text_size?: string;
  readonly text_alignment?: "textStart" | "textCenter" | "textEnd";
  readonly text_style?: "bold" | "italic" | "normal";
  readonly text_color?: string;
}
export interface RcsTemplateLineDecoration {
  readonly height?: string;
  readonly background?: string;
}
export interface RcsTemplateTextItem {
  readonly text: {
    readonly param: string;
    readonly value: string;
    readonly set_view_all?: boolean;
    readonly view_all?: number;
    readonly decoration?: RcsTemplateTextDecoration;
  };
}
export interface RcsTemplateFileReferenceItem {
  readonly file: {
    readonly param: string;
    readonly reference: RcsTemplateFileReference;
  };
}
export interface RcsTemplateFileLogoItem {
  readonly file: { readonly param: string; readonly logo_id: string };
}
export interface RcsTemplateLineItem {
  readonly line: {
    readonly line_index: number;
    readonly decoration?: RcsTemplateLineDecoration;
  };
}
export type RcsTemplateBodyItem =
  | RcsTemplateTextItem
  | RcsTemplateFileReferenceItem
  | RcsTemplateFileLogoItem
  | RcsTemplateLineItem;

export interface RcsTemplateMapCoordinates {
  readonly latitude: number;
  readonly longitude: number;
  readonly label: string;
}
export type RcsTemplateAction =
  | { readonly display_text?: string; readonly postback: { readonly data: string } }
  | { readonly display_text?: string; readonly url: { readonly url: string } }
  | {
      readonly display_text?: string;
      readonly map:
        | {
            readonly fallback_url: string;
            readonly coordinates: RcsTemplateMapCoordinates;
          }
        | {
            readonly fallback_url: string;
            readonly query: { readonly query: string };
          };
    }
  | {
      readonly display_text?: string;
      readonly calendar: {
        readonly start_time: string;
        readonly end_time: string;
        readonly title: string;
        readonly description: string;
      };
    }
  | { readonly display_text?: string; readonly clipboard: { readonly text: string } }
  | {
      readonly display_text?: string;
      readonly compose: { readonly phone_number: string; readonly text: string };
    }
  | {
      readonly display_text?: string;
      readonly dialer: { readonly phone_number: string };
    };
export interface RcsTemplateButton {
  readonly suggestions: readonly { readonly action: RcsTemplateAction }[];
}
export interface RcsTemplateV2CreateInput {
  readonly form_id: string;
  readonly cust_template_id: string;
  readonly name: string;
  readonly body: readonly RcsTemplateBodyItem[];
  readonly buttons?: readonly RcsTemplateButton[];
}
export interface RcsTemplateV2UpdateInput {
  readonly form_id: string;
  readonly name: string;
  readonly body: readonly RcsTemplateBodyItem[];
  readonly buttons?: readonly RcsTemplateButton[];
}
export interface RcsTemplateV1TemplateInput {
  readonly cust_template_id: string;
  readonly form_id: string;
  readonly name: string;
  // The V1 formatted skeleton is the contract's declared opaque JSON object: it is carried
  // verbatim rather than projected into invented provider fields.
  readonly formatted_string: RcsTemplateOpaqueObject;
}
export type RcsTemplateCommand =
  | {
      readonly operation: "create_v1";
      readonly create_v1: { readonly templates: readonly RcsTemplateV1TemplateInput[] };
    }
  | { readonly operation: "create_v2"; readonly create_v2: RcsTemplateV2CreateInput }
  | {
      readonly operation: "update_v1";
      readonly update_v1: {
        readonly messagebase_id: string;
        readonly template: RcsTemplateV1TemplateInput;
      };
    }
  | {
      readonly operation: "update_v2";
      readonly update_v2: {
        readonly messagebase_id: string;
        readonly template: RcsTemplateV2UpdateInput;
      };
    }
  | { readonly operation: "cancel"; readonly cancel: RcsTemplateTarget }
  | { readonly operation: "delete"; readonly delete: RcsTemplateTarget };

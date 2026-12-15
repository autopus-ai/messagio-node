// Member-authorised request and response models. A member session is a different credential
// from the customer API key, so it gets its own client options rather than reusing ClientOptions.
export interface MemberClientOptions {
  memberBaseURL: string;
  sessionToken: string;
  workspaceID: string;
  fetch?: typeof globalThis.fetch;
  // Timeout of one request in ms: 1-600000, default 30000. An expired request is a "network"
  // error; the signal passed to a call still ends it sooner, as "aborted".
  timeoutMs?: number;
}
export interface KakaoGroupAssignInput {
  group_id: string;
}
export interface KakaoGroupReleaseInput {
  version: number;
}
export interface KakaoGroupAssignmentQuery {
  limit?: number;
  after_group_id?: string;
}
export interface KakaoGroupAssignment {
  id: string;
  profile_id: string;
  group_id: string;
  state: "ACTIVE" | "RELEASED";
  version: number;
  created_at: string;
  updated_at: string;
}
export interface KakaoGroupAssignmentPage {
  assignments: KakaoGroupAssignment[];
  next_after_group_id: string;
}
// The stored-instrument family. A card and a bank account are two kinds of one instrument:
// they share the cap of five, the one-PRIMARY rule, the CAS version and the masked number,
// and they differ only in the single field their kind projects. The union is closed over
// `kind`, so reading `card_company` off an account — or `bank_code` off a card — does not
// type-check and cannot be reached by narrowing the wrong way.
export interface StoredInstrumentBase {
  id: string;
  role: "PRIMARY" | "SECONDARY";
  masked_number: string;
  registered_at: string;
  version: number;
  // True when the verification debit could not be cancelled. The method is still stored.
  // Always false for an account: its registration is the authentication, so there is no
  // probe debit that could fail to reverse.
  verification_warning: boolean;
}
export interface CardInstrument extends StoredInstrumentBase {
  kind: "CARD";
  card_company: string;
}
export interface AccountInstrument extends StoredInstrumentBase {
  kind: "ACCOUNT";
  bank_code: string;
}
export type PaymentMethod = CardInstrument | AccountInstrument;
export interface PaymentMethodList {
  methods: PaymentMethod[];
}
export interface PaymentMethodVersionInput {
  expected_version: number;
}
// The three elements an advertising body must carry. The names are the server's stable wire
// values; an element outside this set is a protocol failure rather than a value to display,
// because a composer that cannot name what is missing cannot fix it.
export type AdvertisingElement =
  | "AD_PREFIX"
  | "UNSUBSCRIBE_NUMBER"
  | "COMPANY_NAME";
// The computed advertising-label state that rides every fallback read and every acceptance of
// a fallback configuration. It is the server's judgement: a client never derives `complete`
// from the body it holds, and never drops the field when it is present.
//
// `enforced` is false while the server only warns — an incomplete configuration was stored,
// accepted and still sends — and `stage` records which rule judged it. When `enforced` turns
// true the same incomplete state is refused at write time instead.
export interface AdvertisingCompliance {
  required: boolean;
  complete: boolean;
  missing: AdvertisingElement[];
  enforced: boolean;
  stage: "WARN" | "ENFORCE";
}
export type SupportStatus = "STANDBY" | "IN_PROGRESS" | "FINISHED";
// The only content types the support family accepts. The list is the server's, restated so a
// request the server would refuse is refused here first.
export type SupportContentType = "image/jpeg" | "image/png" | "application/pdf";
// One visible attachment of an inquiry or a reply. The stored object key is never projected:
// a read mints a fresh, time-limited download URL instead. Treat download_url as a credential
// valid only until download_expires_at, and read the parent again to obtain another.
export interface SupportAttachment {
  id: string;
  content_type: SupportContentType;
  byte_size: number;
  created_at: string;
  download_url: string;
  download_expires_at: string;
}
// The key an upload target handed back, resubmitted with the inquiry or reply it belongs to.
export interface SupportAttachmentInput {
  object_key: string;
  content_type: SupportContentType;
  byte_size: number;
}
// The declared upload-target request: the caller's own SHA-256 of the bytes it will upload.
export interface SupportUploadRequest {
  digest: string;
  content_type: SupportContentType;
  byte_size: number;
}
// An upload target is exactly these three fields. upload_url is a credential that expires at
// expires_at; it is never stored, logged or reused past that instant.
export interface SupportUploadTarget {
  object_key: string;
  upload_url: string;
  expires_at: string;
}
export interface SupportReply {
  id: string;
  body: string;
  created_at: string;
  file_count: number;
  attachments: SupportAttachment[];
}
export interface SupportHistoryEntry {
  id: string;
  body: string;
  status: SupportStatus;
  version: number;
  replies: SupportReply[];
  created_at: string;
  updated_at: string;
  file_count: number;
  attachments: SupportAttachment[];
  replied_at?: string;
  // Why the server retains this inquiry. It is never derived from version or timestamps.
  retention: "ARCHIVED" | "ANSWERED";
}
export interface SupportHistoryPage {
  items: SupportHistoryEntry[];
  next_cursor?: string;
}
export interface SupportHistoryQuery {
  limit?: number;
  cursor?: string;
}
// A live inquiry. It carries no retention reason: retention is a property of the retained
// history read (SUP10) only, so the two projections are not interchangeable.
export interface SupportInquiry {
  id: string;
  body: string;
  status: SupportStatus;
  version: number;
  replies: SupportReply[];
  created_at: string;
  updated_at: string;
  file_count: number;
  attachments: SupportAttachment[];
  replied_at?: string;
}
export interface SupportInquiryPage {
  items: SupportInquiry[];
  next_cursor?: string;
}
export interface SupportListQuery {
  limit?: number;
  cursor?: string;
  status?: SupportStatus;
}
export interface SupportCreateInput {
  body: string;
  attachments?: SupportAttachmentInput[];
}
// Editing an inquiry is a compare-and-set on the version the caller already read.
export interface SupportUpdateInput {
  body: string;
  expected_version: number;
}
export interface SupportArchiveInput {
  expected_version: number;
}

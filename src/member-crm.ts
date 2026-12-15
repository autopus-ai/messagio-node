import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { queryString } from "./member-query.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import { condition, contactID, fields, named, patchFields, refuse, segmentID, tagID } from "./member-crm-shape.js";
import { contactTag, segment, segmentCount, segmentList, tag, tagColor, tagList } from "./member-crm-projections.js";
import type {
  CrmContactTag,
  CrmSegment,
  CrmSegmentCount,
  CrmSegmentCreateInput,
  CrmSegmentList,
  CrmSegmentPatchInput,
  CrmTag,
  CrmTagCreateInput,
  CrmTagList,
  CrmTagPatchInput,
  CrmVersionInput,
} from "./member-crm-types.js";
export type * from "./member-crm-types.js";

// The registry's request ceiling for every CRM body row.
const bodyBytes = 8192;
const tagChecks = { name: (value: unknown) => named(value), color: tagColor };
const segmentChecks = { name: (value: unknown) => named(value), condition };

// MemberCrm owns head 108's tags, contact tags and segments (CRM01-CRM13). Only the two creates
// declare an Idempotency-Key, and both require the caller's own; every other write is guarded by
// the version the caller read, which the client never fills in for it.
export class MemberCrm {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // CRM01
  async listTags(options: RequestOptions = {}): Promise<CrmTagList> {
    return tagList(await this.#call("/tags", "GET", 200, options));
  }
  // CRM02. A tag name may carry personal data, so the server stores it sealed; it is still
  // answered to the member who may read it.
  async createTag(input: CrmTagCreateInput, options: SendOptions): Promise<CrmTag> {
    check(visible(options?.idempotencyKey, 128));
    const body = fields(input, ["name", "color"], [], tagChecks);
    return tag(await this.#call("/tags", "POST", 201, options, body, options.idempotencyKey));
  }
  // CRM03
  async updateTag(tagId: string, input: CrmTagPatchInput, options: RequestOptions = {}): Promise<CrmTag> {
    const body = patchFields(input, ["name", "color"], tagChecks);
    return tag(await this.#call(this.#tag(tagId), "PATCH", 200, options, body));
  }
  // CRM04 is OWNER/ADMIN and states the version as a query rather than a body.
  async deleteTag(tagId: string, input: CrmVersionInput, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#tag(tagId) + this.#version(input), "DELETE", 204, options);
  }
  // CRM05
  async listContactTags(contactId: string, options: RequestOptions = {}): Promise<CrmTagList> {
    return tagList(await this.#call(this.#contact(contactId), "GET", 200, options));
  }
  // CRM06 is a bodyless put: attaching an attached tag answers the same link again.
  async tagContact(contactId: string, tagId: string, options: RequestOptions = {}): Promise<CrmContactTag> {
    const path = this.#contact(contactId) + "/" + this.#tagID(tagId);
    return contactTag(await this.#call(path, "PUT", 200, options), contactId, tagId);
  }
  // CRM07
  async untagContact(contactId: string, tagId: string, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#contact(contactId) + "/" + this.#tagID(tagId), "DELETE", 204, options);
  }
  // CRM08
  async listSegments(options: RequestOptions = {}): Promise<CrmSegmentList> {
    return segmentList(await this.#call("/segments", "GET", 200, options));
  }
  // CRM09
  async createSegment(input: CrmSegmentCreateInput, options: SendOptions): Promise<CrmSegment> {
    check(visible(options?.idempotencyKey, 128));
    const body = fields(input, ["name", "condition"], [], segmentChecks);
    return segment(await this.#call("/segments", "POST", 201, options, body, options.idempotencyKey));
  }
  // CRM10
  async getSegment(segmentId: string, options: RequestOptions = {}): Promise<CrmSegment> {
    const answer = segment(await this.#call(this.#segment(segmentId), "GET", 200, options));
    refuse(answer.id === segmentId);
    return answer;
  }
  // CRM11
  async updateSegment(segmentId: string, input: CrmSegmentPatchInput, options: RequestOptions = {}): Promise<CrmSegment> {
    const body = patchFields(input, ["name", "condition"], segmentChecks);
    return segment(await this.#call(this.#segment(segmentId), "PATCH", 200, options, body));
  }
  // CRM12 is OWNER/ADMIN, like CRM04.
  async deleteSegment(segmentId: string, input: CrmVersionInput, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#segment(segmentId) + this.#version(input), "DELETE", 204, options);
  }
  // CRM13. The count stops at 5000 and the server bounds it to two seconds; it records nothing.
  async countSegment(input: { condition: Record<string, unknown> }, options: RequestOptions = {}): Promise<CrmSegmentCount> {
    const body = fields(input, ["condition"], [], { condition });
    return segmentCount(await this.#call("/segments:count", "POST", 200, options, body));
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const path = this.#transport.v1("/crm" + suffix);
    if (body === undefined) return this.#transport.request(path, method, expected, options);
    return this.#transport.request(path, method, expected, options, JSON.stringify(body), idempotencyKey, bodyBytes);
  }
  #version(input: CrmVersionInput): string {
    const { expected_version } = fields(input, ["expected_version"], [], {
      expected_version: (value) => Number.isSafeInteger(value) && Number(value) >= 1,
    });
    return queryString({ expected_version: expected_version as number });
  }
  // Item paths are built only from well-formed ids, so a missing or traversing id can never
  // address the collection or a sibling route instead.
  #tagID(tagId: string): string {
    check(typeof tagId === "string" && tagID.test(tagId));
    return tagId;
  }
  #tag(tagId: string): string {
    return "/tags/" + this.#tagID(tagId);
  }
  #contact(contactId: string): string {
    check(typeof contactId === "string" && contactID.test(contactId));
    return "/contacts/" + contactId + "/tags";
  }
  #segment(segmentId: string): string {
    check(typeof segmentId === "string" && segmentID.test(segmentId));
    return "/segments/" + segmentId;
  }
}

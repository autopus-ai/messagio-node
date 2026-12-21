import { MemberTransport } from "./member-transport.js";
import {
  expectedVersionBody,
  paymentMethodList,
  paymentMethod,
} from "./member-projections.js";
import { check, segment, visible } from "./validation.js";
import { MemberReservations } from "./member-reservations.js";
import { MemberReservationSplitGroups } from "./member-reservation-split.js";
import { MemberReservationRepeatPlans } from "./member-reservation-repeat.js";
import { MemberMessageBatches } from "./member-message-batches.js";
import { MemberMessageGroups } from "./member-message-groups.js";
import { MemberMessageGroupOutcomes } from "./member-message-group-outcomes.js";
import { MemberSavedTexts } from "./member-saved-texts.js";
import { MemberWallet } from "./member-wallet.js";
import { MemberNotificationRecipients } from "./member-notification-recipients.js";
import { MemberProofSettings } from "./member-proof-settings.js";
import { MemberProofDocuments } from "./member-proof-documents.js";
import { MemberAutoRecharge } from "./member-auto-recharge.js";
import { MemberVouchers } from "./member-vouchers.js";
import { MemberSenderReview } from "./member-sender-review.js";
import { MemberSenderEvidence } from "./member-sender-evidence.js";
import { MemberSenderPreferences } from "./member-sender-preferences.js";
import { MemberKakaoTemplates } from "./member-kakao-templates.js";
import { MemberKakaoCatalog } from "./member-kakao-catalog.js";
import { MemberKakaoBrandTemplates } from "./member-kakao-brand.js";
import { MemberKakaoFallback } from "./member-kakao-fallback.js";
import { MemberKakaoBroadcast } from "./member-kakao-broadcast.js";
import { MemberRcsTemplates } from "./member-rcs-templates.js";
import { MemberRcsChatbotAdmin } from "./member-rcs-admin.js";
import { MemberCashInstruments } from "./member-cash-instruments.js";
import { MemberAutomation } from "./member-automation.js";
import { MemberAccountInbox } from "./member-inbox.js";
import { MemberCustomerInbox } from "./member-customer-inbox.js";
import { MemberReservationDashboard } from "./member-dashboard.js";
import { MemberKakaoProfiles } from "./member-kakao-profiles.js";
import { MemberAlimtalkMessages } from "./member-alimtalk.js";
import { MemberAlimtalkGroups } from "./member-alimtalk-groups.js";
import { MemberNavertalkMessages } from "./member-navertalk.js";
import { MemberSupport } from "./member-support.js";
import { MemberSenders } from "./member-sender-directory.js";
import { MemberOAuthConsent } from "./member-oauth-consent.js";
import { MemberSendRestriction } from "./member-send-restriction.js";
import { MemberRcsMessages } from "./member-rcs-messages.js";
import { MemberSettlement } from "./member-settlement.js";
import { MemberRcsAuthority } from "./member-rcs-authority.js";
import { MemberRcsContent } from "./member-rcs-content.js";
import { MemberRecipientFiles } from "./member-recipient-files.js";
import { MemberBlockCall } from "./member-block-call.js";
import { MemberKakaoAdChannel } from "./member-kakao-ad-channel.js";
import { MemberMessagingExperiments } from "./member-messaging-experiments.js";
import { MemberSenderNumberLimits } from "./member-sender-limits.js";
import { MemberKakaoBrandMessages } from "./member-kakao-brand-send.js";
import { MemberWebhookEndpoints } from "./member-webhooks.js";
import { MemberCrm } from "./member-crm.js";
import { MemberCrmData } from "./member-crm-cdp.js";
import { MemberCrmGrowth } from "./member-crm-growth.js";
import { MemberCrmPlus } from "./member-crm-plus.js";
import { MemberCrmTopics } from "./member-crm-topics.js";
import { MemberCrmOnsite } from "./member-crm-onsite.js";
import { MemberAutomationFlows } from "./member-automation-flows.js";
import { MemberAutomationCommerce } from "./member-automation-commerce.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  MemberClientOptions,
  PaymentMethod,
  PaymentMethodList,
  PaymentMethodVersionInput,
} from "./member-types.js";
export type * from "./member-types.js";
export * from "./member-reservations.js";
export * from "./member-reservation-split.js";
export * from "./member-reservation-repeat.js";
export * from "./member-message-batches.js";
export * from "./member-message-groups.js";
export * from "./member-message-group-outcomes.js";
export * from "./member-saved-texts.js";
export * from "./member-wallet.js";
export * from "./member-notification-recipients.js";
export * from "./member-proof-settings.js";
export * from "./member-proof-documents-types.js";
export * from "./member-proof-documents.js";
export * from "./member-auto-recharge-types.js";
export * from "./member-auto-recharge.js";
export * from "./member-vouchers-types.js";
export * from "./member-vouchers.js";
export * from "./member-sender-review.js";
export * from "./member-sender-evidence.js";
export * from "./member-sender-preferences.js";
export * from "./member-kakao-templates.js";
export * from "./member-kakao-catalog.js";
export * from "./member-kakao-brand.js";
export * from "./member-kakao-brand-validation.js";
export * from "./member-kakao-fallback.js";
export * from "./member-kakao-broadcast.js";
export * from "./member-rcs-templates.js";
export * from "./member-rcs-admin.js";
export * from "./member-cash-instruments.js";
export * from "./member-automation.js";
export * from "./member-inbox.js";
export * from "./member-customer-inbox.js";
export * from "./member-dashboard.js";
export * from "./member-kakao-profiles.js";
export * from "./member-alimtalk.js";
export * from "./member-alimtalk-groups.js";
export * from "./member-navertalk.js";
export * from "./member-support.js";
export * from "./member-sender-directory.js";
export * from "./member-oauth-consent.js";
export * from "./member-send-restriction.js";
export * from "./member-rcs-messages.js";
export * from "./member-settlement-types.js";
export * from "./member-settlement.js";
export * from "./member-rcs-authority.js";
export * from "./member-rcs-content.js";
export * from "./member-recipient-files.js";
export * from "./member-block-call.js";
export * from "./member-kakao-ad-channel.js";
export * from "./member-messaging-experiments.js";
export * from "./member-messaging-experiment-assignment.js";
export * from "./member-sender-limits.js";
export * from "./member-kakao-brand-send.js";
export * from "./member-webhooks.js";
export * from "./member-crm.js";
export * from "./member-crm-cdp.js";
export * from "./member-crm-growth.js";
export * from "./member-crm-plus.js";
export * from "./member-crm-topics.js";
export * from "./member-crm-onsite.js";
export * from "./member-automation-flows.js";
export * from "./member-automation-commerce.js";
// The receiver-side signature check ships beside the endpoint family that issues the secret.
export * from "./webhook-signature.js";
export { MemberTransport } from "./member-transport.js";

/**
 * MsgmcpMemberClient speaks the member-session surface: workspace-scoped routes authorised by a
 * member session, not by the customer API key. Every mutation carries the caller's own
 * idempotency key and no outcome is ever retried automatically. Families that own more than a
 * handful of routes are reached through their own bounded sub-client.
 *
 * @beta The member (console workspace-management) client may change before 1.0 and is outside
 * the SDK's semver stability promise. The API-key client (MsgmcpClient, CrmIngestClient and the
 * webhook helpers) is the stable public surface.
 */
export class MsgmcpMemberClient {
  #transport: MemberTransport;
  readonly reservations: MemberReservations;
  readonly reservationSplitGroups: MemberReservationSplitGroups;
  readonly reservationRepeatPlans: MemberReservationRepeatPlans;
  readonly messageBatches: MemberMessageBatches;
  readonly messageGroups: MemberMessageGroups;
  readonly messageGroupOutcomes: MemberMessageGroupOutcomes;
  readonly savedTexts: MemberSavedTexts;
  readonly wallet: MemberWallet;
  readonly notificationRecipients: MemberNotificationRecipients;
  readonly proofSettings: MemberProofSettings;
  readonly proofDocuments: MemberProofDocuments;
  readonly autoRecharge: MemberAutoRecharge;
  readonly vouchers: MemberVouchers;
  readonly senderReview: MemberSenderReview;
  readonly senderEvidence: MemberSenderEvidence;
  readonly senderPreferences: MemberSenderPreferences;
  readonly kakaoTemplates: MemberKakaoTemplates;
  readonly kakaoCatalog: MemberKakaoCatalog;
  readonly kakaoBrandTemplates: MemberKakaoBrandTemplates;
  readonly kakaoFallback: MemberKakaoFallback;
  readonly kakaoBroadcast: MemberKakaoBroadcast;
  readonly rcsTemplates: MemberRcsTemplates;
  readonly rcsChatbotAdmin: MemberRcsChatbotAdmin;
  readonly cashInstruments: MemberCashInstruments;
  readonly automation: MemberAutomation;
  readonly accountInbox: MemberAccountInbox;
  readonly customerInbox: MemberCustomerInbox;
  readonly reservationDashboard: MemberReservationDashboard;
  readonly kakaoProfiles: MemberKakaoProfiles;
  readonly alimtalkMessages: MemberAlimtalkMessages;
  readonly alimtalkGroups: MemberAlimtalkGroups;
  readonly navertalkMessages: MemberNavertalkMessages;
  readonly support: MemberSupport;
  readonly senders: MemberSenders;
  readonly oauthConsent: MemberOAuthConsent;
  readonly sendRestriction: MemberSendRestriction;
  readonly rcsMessages: MemberRcsMessages;
  readonly settlement: MemberSettlement;
  readonly rcsAuthority: MemberRcsAuthority;
  readonly rcsContent: MemberRcsContent;
  readonly recipientFiles: MemberRecipientFiles;
  readonly blockCall: MemberBlockCall;
  readonly kakaoAdChannel: MemberKakaoAdChannel;
  readonly messagingExperiments: MemberMessagingExperiments;
  readonly senderNumberLimits: MemberSenderNumberLimits;
  readonly kakaoBrandMessages: MemberKakaoBrandMessages;
  readonly webhookEndpoints: MemberWebhookEndpoints;
  // Head 108: tags and segments, and the customer-data registries, explorer and settings.
  readonly crm: MemberCrm;
  readonly crmData: MemberCrmData;
  readonly crmGrowth: MemberCrmGrowth;
  readonly crmPlus: MemberCrmPlus;
  // Heads 167 and 168: subscription topics and on-site messages.
  readonly crmTopics: MemberCrmTopics;
  readonly crmOnsite: MemberCrmOnsite;
  // Head 109: event-triggered workflows and their run history.
  readonly automationFlows: MemberAutomationFlows;
  readonly automationCommerce: MemberAutomationCommerce;
  constructor(options: MemberClientOptions) {
    this.#transport = new MemberTransport(options);
    this.reservations = new MemberReservations(this.#transport);
    this.reservationSplitGroups = new MemberReservationSplitGroups(
      this.#transport,
    );
    this.reservationRepeatPlans = new MemberReservationRepeatPlans(
      this.#transport,
    );
    this.messageBatches = new MemberMessageBatches(this.#transport);
    this.messageGroups = new MemberMessageGroups(this.#transport);
    this.messageGroupOutcomes = new MemberMessageGroupOutcomes(this.#transport);
    this.savedTexts = new MemberSavedTexts(this.#transport);
    this.wallet = new MemberWallet(this.#transport);
    this.notificationRecipients = new MemberNotificationRecipients(
      this.#transport,
    );
    this.proofSettings = new MemberProofSettings(this.#transport);
    this.proofDocuments = new MemberProofDocuments(this.#transport);
    this.autoRecharge = new MemberAutoRecharge(this.#transport);
    this.vouchers = new MemberVouchers(this.#transport);
    this.senderReview = new MemberSenderReview(this.#transport);
    this.senderEvidence = new MemberSenderEvidence(this.#transport);
    this.senderPreferences = new MemberSenderPreferences(this.#transport);
    this.kakaoTemplates = new MemberKakaoTemplates(this.#transport);
    this.kakaoCatalog = new MemberKakaoCatalog(this.#transport);
    this.kakaoBrandTemplates = new MemberKakaoBrandTemplates(this.#transport);
    this.kakaoFallback = new MemberKakaoFallback(this.#transport);
    this.kakaoBroadcast = new MemberKakaoBroadcast(this.#transport);
    this.rcsTemplates = new MemberRcsTemplates(this.#transport);
    this.rcsChatbotAdmin = new MemberRcsChatbotAdmin(this.#transport);
    this.cashInstruments = new MemberCashInstruments(this.#transport);
    this.automation = new MemberAutomation(this.#transport);
    this.accountInbox = new MemberAccountInbox(this.#transport);
    this.customerInbox = new MemberCustomerInbox(this.#transport);
    this.reservationDashboard = new MemberReservationDashboard(
      this.#transport,
    );
    this.kakaoProfiles = new MemberKakaoProfiles(this.#transport);
    this.alimtalkMessages = new MemberAlimtalkMessages(this.#transport);
    this.alimtalkGroups = new MemberAlimtalkGroups(this.#transport);
    this.navertalkMessages = new MemberNavertalkMessages(this.#transport);
    this.support = new MemberSupport(this.#transport);
    this.senders = new MemberSenders(this.#transport);
    this.oauthConsent = new MemberOAuthConsent(this.#transport);
    this.sendRestriction = new MemberSendRestriction(this.#transport);
    this.rcsMessages = new MemberRcsMessages(this.#transport);
    this.settlement = new MemberSettlement(this.#transport);
    this.rcsAuthority = new MemberRcsAuthority(this.#transport);
    this.rcsContent = new MemberRcsContent(this.#transport);
    this.recipientFiles = new MemberRecipientFiles(this.#transport);
    this.blockCall = new MemberBlockCall(this.#transport);
    this.kakaoAdChannel = new MemberKakaoAdChannel(this.#transport);
    this.messagingExperiments = new MemberMessagingExperiments(
      this.#transport,
    );
    this.senderNumberLimits = new MemberSenderNumberLimits(this.#transport);
    this.kakaoBrandMessages = new MemberKakaoBrandMessages(this.#transport);
    this.webhookEndpoints = new MemberWebhookEndpoints(this.#transport);
    this.crm = new MemberCrm(this.#transport);
    this.crmData = new MemberCrmData(this.#transport);
    this.crmGrowth = new MemberCrmGrowth(this.#transport);
    this.crmPlus = new MemberCrmPlus(this.#transport);
    this.crmTopics = new MemberCrmTopics(this.#transport);
    this.crmOnsite = new MemberCrmOnsite(this.#transport);
    this.automationFlows = new MemberAutomationFlows(this.#transport);
    this.automationCommerce = new MemberAutomationCommerce(this.#transport);
  }
  async listPaymentMethods(
    options: RequestOptions = {},
  ): Promise<PaymentMethodList> {
    return paymentMethodList(
      await this.#transport.request(this.#payments(), "GET", 200, options),
    );
  }
  async promotePaymentMethod(
    paymentMethodID: string,
    input: PaymentMethodVersionInput,
    options: SendOptions,
  ): Promise<PaymentMethod> {
    check(visible(options?.idempotencyKey, 128));
    const id = segment(paymentMethodID);
    return paymentMethod(
      await this.#transport.request(
        this.#payments() + "/" + id + "/promote",
        "POST",
        200,
        options,
        expectedVersionBody(input),
        options?.idempotencyKey,
      ),
      paymentMethodID,
    );
  }
  async deletePaymentMethod(
    paymentMethodID: string,
    input: PaymentMethodVersionInput,
    options: SendOptions,
  ): Promise<void> {
    check(visible(options?.idempotencyKey, 128));
    const id = segment(paymentMethodID);
    await this.#transport.request(
      this.#payments() + "/" + id,
      "DELETE",
      204,
      options,
      expectedVersionBody(input),
      options?.idempotencyKey,
    );
  }
  #payments(): string {
    return this.#transport.v1("/payment-methods");
  }
}

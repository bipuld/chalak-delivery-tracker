export type Role = 'dispatcher' | 'driver';
export type Lang = 'en' | 'ne' | 'es';
export type Status = 'pending' | 'assigned' | 'on_the_way' | 'delivered' | 'failed' | 'cancelled';
export type VehicleKind = 'bike' | 'scooter' | 'cycle' | 'car' | 'auto' | 'van' | 'pickup' | 'truck';

export interface User { id: number; name: string; phone: string; role: Role; language: Lang; company_name: string; company_phone: string; country?: string; identity: IdentityState; must_verify: boolean; about?: string; photo?: string; email?: string | null; email_verified?: boolean; needs_email?: boolean; ask_code?: boolean; muted?: string[] }
export type Flag = 'not_received' | 'wrong_code' | 'no_code' | 'fake_gps' | 'far' | 'no_place' | 'late';
export interface Driver { id: number; name: string; phone: string; email: string | null; language: Lang; is_active: boolean; identity: IdentityState; licence_expires: string | null; email_verified?: boolean }
export interface Vehicle { id: number; plate: string; kind: VehicleKind; active: boolean }
export interface DeliveryEvent { id: number; status: Status; note: string; occurred_at: string; actor_name: string }
export interface Delivery {
  id: number; status: Status; driver: number | null; driver_name: string | null;
  customer_name: string; customer_phone: string; address: string;
  lat: number | null; lng: number | null; notes: string; cod_amount: string;
  created_at: string; closed_at: string | null; tracking_url: string; reference?: string;
  urgent: boolean; scheduled_for: string | null; recipient_name: string; rating: number | null; rating_comment: string;
  cash_collected?: string | null; cash_note?: string;
  has_photo?: boolean;
  /** Only for the office: what does not fit together, and the code the customer has. */
  to_check?: boolean; flags?: Partial<Record<Flag, number | true>>; checked_by_name?: string; door_code?: string;
  events?: DeliveryEvent[];
  eta_minutes?: number | null;
  risk?: { reason: 'missed_before' | 'known_customer' | 'cash' | 'no_pin' } | null;
}
export interface MessageDraft { customer_name: string; customer_phone: string; address: string; cod_amount: string; notes: string }
export interface PlanItem { delivery: number; customer_name: string; address: string; urgent: boolean; driver: number; driver_name: string; extra_m: number | null; stops: number | null; on_duty: boolean }
export interface Way { path: [number, number][]; distance_m: number; minutes: number; roads: boolean }
export interface Trip {
  id: string; driver: number; driver_name: string; plate: string;
  started_at: string; ended_at: string | null; distance_m: number;
}
export interface Point { recorded_at: string; lat: number; lng: number; accuracy: number | null; speed: number | null }
export interface LiveDriver {
  driver: number; driver_name: string; phone: string; plate: string; kind: VehicleKind; trip: string;
  lat: number | null; lng: number | null; speed: number | null; at: string | null;
  started_at: string; distance_m: number;
}
export interface Notice { id: number; kind: string; delivery: number | null; title: string; body: string; person?: number | null; vehicle?: VehicleKind | null; created_at: string; read_at: string | null }
export interface Page<T> { count: number; next: string | null; results: T[] }
export interface Report {
  from: string; to: string;
  totals: { delivered: number; failed: number; cash: string; distance_m: number };
  days: { day: string; delivered: number; failed: number }[];
  drivers: { id: number; name: string; delivered: number; failed: number; flagged?: number; cash: string; distance_m: number; minutes: number }[];
}
export type OpType = 'trip_start' | 'trip_end' | 'point' | 'status' | 'proof';
export interface Op { id: string; type: OpType; at: string; data: Record<string, unknown> }
export interface Overview {
  open: number; on_the_way: number; unassigned: number; late: number; delivered_today: number; failed_today: number;
  to_check?: number; on_duty: number; cash_held: string; rating: number | null; ratings: number;
  attention: { id: number; reason: 'failed' | 'late' | 'unassigned'; urgent: boolean; customer_name: string; address: string }[];
}
export interface Handover {
  id: number; driver: number; driver_name: string; amount: string; declared: string | null; note: string; reason: string; objection: string;
  status: 'waiting' | 'confirmed' | 'rejected' | 'withdrawn' | 'void'; received_by_name: string; created_at: string; answered_at: string | null;
}
/** `collected` and `given` count since the driver last owed nothing. `free`: what is left to give apart from what waits for the office. */
export interface CashPerson { id: number; name: string; active: boolean; held: string; collected: string; given: string; waiting: string; free: string }
export interface CashLine {
  id: number; kind: 'collected' | 'handed_over' | 'correction'; amount: string; left: string; note: string; created_at: string;
  delivery: number | null; customer: string; by: string;
}
export interface Cash {
  total: string; drivers: CashPerson[]; waiting: Handover[]; objections: Handover[]; history: Handover[];
  today: { id: number; name: string; amount: string }[];
}
export interface MyCash extends CashPerson { history: Handover[] }
export interface CashBook extends CashPerson { rows: CashLine[] }
export interface Customer { customer_name: string; customer_phone: string; address: string; lat: number | null; lng: number | null }
export type IdType = 'citizenship' | 'national_id' | 'passport' | 'state_id';
export type IdentityState = 'none' | 'pending' | 'verified' | 'rejected';
export type DocumentKind = 'licence' | 'id_card' | 'id_back' | 'selfie' | 'vehicle';
export interface Identity {
  state: IdentityState; note: string; licence_expires: string | null; checked_at: string | null; checked_by: string;
  documents: DocumentKind[]; required: DocumentKind[]; id_type: IdType;
}
export interface Reaction { user: number; sign: string }
export interface ChatMessage {
  reactions?: Reaction[];
  id: number; client_id: string;
  /** The conversation, as this person sees it: office-5, direct-7 or team. */
  chat: string;
  sender: number | null; sender_name: string; text: string; created_at: string;
  media: '' | 'photo' | 'video' | 'file'; media_name: string; media_size: number; media_width: number; media_height: number; media_seconds: number;
  /** The file on this device, for something sent from here. */
  uri?: string;
  /** Only on this device, while on its way. */
  local?: 'sending' | 'failed';
  problem?: 'too_large' | 'not_supported' | 'gone';
}
export interface ChatInfo {
  key: string; kind: 'office' | 'direct' | 'team'; name: string; person: number | null; role: '' | 'driver' | 'dispatcher';
  online: boolean; last_seen: string | null; on_duty: boolean; people: number; unread: number; last: ChatMessage | null;
  /** How far the other side has received and read what this person sent last. */
  got: number; read: number;
}
export interface Call {
  id: string; chat: string; name: string; caller: number; video: boolean;
  /** For everyone, with the ids of those inside now. Otherwise `person` is the other side. */
  group: boolean; members: number[]; person: number | null; age: number;
  state: 'ringing' | 'active' | 'ended' | 'declined' | 'missed'; answered_by: number | null; answered_by_name: string;
  created_at: string; seconds: number;
}
export interface CallSetup { ticket: string; ice: unknown[]; video: boolean; first: boolean; group: boolean; me: { id: number; name: string; photo: string } }
export interface Person {
  id: number; name: string; role: Role; about: string; photo: string;
  reactions?: Reaction[];
  phone: string; email: string; verified: boolean; active: boolean; online: boolean; last_seen: string | null; since: string;
}
export interface Place { name: string; name_ne: string; area: string; lat: number; lng: number; zoom: number }

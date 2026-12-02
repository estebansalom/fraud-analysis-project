// Row shapes for the OBO analytics queries. The generated types are `unknown`
// (OBO queries can't be introspected offline), so we describe them here and
// narrow the hook's `data` with a single assertion where it is read.

export interface FraudKpis {
  total_txns: number | string;
  fraud_count: number | string;
  fraud_amount: number | string;
  fraud_rate: number | string;
  rule_detection_rate: number | string;
  legacy_detection_rate: number | string;
}

export interface FraudTrend {
  event_day: number;
  day_label: string;
  txns: number | string;
  frauds: number | string;
  fraud_amount: number | string;
  fraud_rate: number | string;
}

export interface FraudByType {
  transaction_type: string;
  txns: number | string;
  frauds: number | string;
  fraud_amount: number | string;
  fraud_rate: number | string;
}

export interface FraudByHour {
  hour: number;
  frauds: number | string;
  fraud_rate: number | string;
}

export interface ScoringKpis {
  scored: number | string;
  predicted_fraud: number | string;
  actual_fraud: number | string;
  avg_score: number | string;
  accuracy: number | string;
  precision_rate: number | string;
  fraud_caught: number | string;
  last_scored_at: string | null;
}

export interface ScoredTxn {
  transaction_id: string;
  transaction_type: string;
  amount: number | string;
  fraud_score: number | string;
  predicted_fraud: number;
  is_fraud: number;
  orig_account_id: string;
  dest_account_id: string;
  step: number;
  hour_of_day: number;
  scored_at: string;
}

export interface ScoreBucket {
  bucket_order: number;
  score: string;
  fraud: number | string;
  valid: number | string;
}

export interface ExploreTxn {
  transaction_id: string;
  transaction_type: string;
  amount: number | string;
  fraud_score: number | string;
  predicted_fraud: number;
  is_fraud: number;
  orig_account_id: string;
  dest_account_id: string;
  hour_of_day: number;
}

export interface SuspiciousTxn {
  transaction_id: string;
  risk_level: string;
  risk_score: number;
  transaction_type: string;
  amount: number | string;
  orig_account_id: string;
  dest_account_id: string;
  rules: string;
  dest_fraud_txn_count: number | string;
  dest_has_fraud_history: boolean;
  is_fraud: number;
  is_flagged_fraud: number;
  // Present when the row was routed from the live scoring feed rather than the rule engine.
  source?: 'rules' | 'live';
  fraud_score?: number | string;
  routed_by?: string;
  routed_at?: string;
}

export interface ProcessedHistoryRow {
  transaction_id: string;
  transaction_type: string | null;
  amount: number | string | null;
  fraud_score: number | string | null;
  predicted_fraud: number | null;
  is_fraud: number | null;
  orig_account_id: string | null;
  dest_account_id: string | null;
  processed_by: string | null;
  first_processed_at: string;
}

export interface QueueItem {
  transaction_id: string;
  transaction_type: string | null;
  amount: number | string | null;
  fraud_score: number | string | null;
  risk_level: string | null;
  is_fraud: number | null;
  orig_account_id: string | null;
  dest_account_id: string | null;
  source: string | null;
  routed_by: string;
  routed_at: string;
}

export interface MuleAccount {
  dest_account_id: string;
  dest_account_type: string;
  inbound_txn_count: number | string;
  distinct_sender_count: number | string;
  inbound_amount: number | string;
  fraud_txn_count: number | string;
  fraud_amount: number | string;
  fraud_rate: number | string;
  has_fraud_history: boolean;
}

export type Verdict = 'confirmed_fraud' | 'false_positive' | 'needs_more_info';

export interface Review {
  transaction_id: string;
  verdict: Verdict;
  risk_level: string | null;
  amount: number | string | null;
  notes: string | null;
  reviewed_by: string;
  reviewed_at: string;
  updated_at: string;
}


-- Enable FORCE ROW LEVEL SECURITY on all tables for enhanced security
-- This ensures even table owners must respect RLS policies

ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_customer_names FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_ratings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reassignment_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.custom_payment_methods FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_message_targets FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.email_mfa_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.force_logout_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.indian_names FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ip_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_chat_audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_chat_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_chat_quick_replies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_customer_names FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
ALTER TABLE public.otp_verifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.popup_acknowledgments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.popup_message_targets FORCE ROW LEVEL SECURITY;
ALTER TABLE public.popup_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.postpaid_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.product_media FORCE ROW LEVEL SECURITY;
ALTER TABLE public.product_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;
ALTER TABLE public.proof_of_work FORCE ROW LEVEL SECURITY;
ALTER TABLE public.storefront_products FORCE ROW LEVEL SECURITY;
ALTER TABLE public.support_agent_presence FORCE ROW LEVEL SECURITY;
ALTER TABLE public.top_dropshippers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.trusted_devices FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_rank_reference FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.work_type_categories FORCE ROW LEVEL SECURITY;
ALTER TABLE public.work_types FORCE ROW LEVEL SECURITY;

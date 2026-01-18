-- =============================================
-- PART 3: TRIGGERS
-- =============================================

-- Drop existing triggers first to avoid errors
DROP TRIGGER IF EXISTS update_profiles_updated_at ON public.profiles;
DROP TRIGGER IF EXISTS update_products_updated_at ON public.products;
DROP TRIGGER IF EXISTS update_storefront_products_updated_at ON public.storefront_products;
DROP TRIGGER IF EXISTS update_orders_updated_at ON public.orders;
DROP TRIGGER IF EXISTS update_kyc_submissions_updated_at ON public.kyc_submissions;
DROP TRIGGER IF EXISTS update_payout_requests_updated_at ON public.payout_requests;
DROP TRIGGER IF EXISTS update_platform_settings_updated_at ON public.platform_settings;
DROP TRIGGER IF EXISTS update_order_chat_quick_replies_updated_at ON public.order_chat_quick_replies;
DROP TRIGGER IF EXISTS generate_order_number_trigger ON public.orders;
DROP TRIGGER IF EXISTS protect_profile_fields_trigger ON public.profiles;
DROP TRIGGER IF EXISTS validate_kyc_submission_trigger ON public.kyc_submissions;
DROP TRIGGER IF EXISTS credit_wallet_on_order_completed_trigger ON public.orders;

-- Create updated_at triggers
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_storefront_products_updated_at
  BEFORE UPDATE ON public.storefront_products
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_kyc_submissions_updated_at
  BEFORE UPDATE ON public.kyc_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_payout_requests_updated_at
  BEFORE UPDATE ON public.payout_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_platform_settings_updated_at
  BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_order_chat_quick_replies_updated_at
  BEFORE UPDATE ON public.order_chat_quick_replies
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Order number generation trigger
CREATE TRIGGER generate_order_number_trigger
  BEFORE INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.generate_order_number();

-- Profile protection trigger
CREATE TRIGGER protect_profile_fields_trigger
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_fields();

-- KYC validation trigger
CREATE TRIGGER validate_kyc_submission_trigger
  BEFORE INSERT OR UPDATE ON public.kyc_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_kyc_submission();

-- Wallet credit on order completion trigger
CREATE TRIGGER credit_wallet_on_order_completed_trigger
  AFTER UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.credit_wallet_on_order_completed();

-- Auth trigger for new user creation
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- =============================================
-- ENABLE RLS ON ALL TABLES
-- =============================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storefront_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_customer_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indian_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_chat_quick_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_chat_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_customer_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ip_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.force_logout_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_verifications ENABLE ROW LEVEL SECURITY;

-- =============================================
-- STORAGE BUCKETS
-- =============================================

INSERT INTO storage.buckets (id, name, public) VALUES ('kyc-documents', 'kyc-documents', false) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('branding', 'branding', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('videos', 'videos', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('payout-documents', 'payout-documents', false) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('payment-proofs', 'payment-proofs', false) ON CONFLICT (id) DO NOTHING;

-- =============================================
-- DEFAULT DATA
-- =============================================

-- Default platform settings
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('platform_name', 'Afflux', 'Platform display name'),
  ('commission_rate', '100', 'Default commission rate percentage'),
  ('minimum_payout', '500', 'Minimum payout amount'),
  ('auto_approve_users', 'false', 'Auto approve new user registrations'),
  ('auto_credit_on_complete', 'false', 'Auto credit wallet on order completion'),
  ('kyc_required_for_payout', 'true', 'Require KYC approval for payouts')
ON CONFLICT (key) DO NOTHING;

-- Default Indian names
INSERT INTO public.indian_names (name, is_active) VALUES
  ('Aarav', true),
  ('Vivaan', true),
  ('Aditya', true),
  ('Vihaan', true),
  ('Arjun', true),
  ('Sai', true),
  ('Reyansh', true),
  ('Krishna', true),
  ('Ishaan', true),
  ('Shaurya', true),
  ('Priya', true),
  ('Ananya', true),
  ('Diya', true),
  ('Saanvi', true),
  ('Aanya', true),
  ('Aadhya', true),
  ('Avni', true),
  ('Myra', true),
  ('Sara', true),
  ('Aisha', true)
ON CONFLICT (name) DO NOTHING;

-- =============================================
-- REALTIME SUBSCRIPTIONS
-- =============================================

ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.order_chat_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
ALTER PUBLICATION supabase_realtime ADD TABLE public.payout_requests;
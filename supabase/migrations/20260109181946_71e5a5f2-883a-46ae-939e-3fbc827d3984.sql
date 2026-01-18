-- =============================================
-- PART 4: RLS POLICIES
-- =============================================

-- Drop existing policies first to avoid conflicts
DO $$ 
DECLARE
    r RECORD;
BEGIN
    FOR r IN (
        SELECT schemaname, tablename, policyname 
        FROM pg_policies 
        WHERE schemaname = 'public'
    ) LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    END LOOP;
END $$;

-- =============================================
-- PROFILES POLICIES
-- =============================================

CREATE POLICY "Users can view their own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all profiles" ON public.profiles
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Users can update their own profile safely" ON public.profiles
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can update all profiles" ON public.profiles
  FOR UPDATE USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- USER ROLES POLICIES
-- =============================================

CREATE POLICY "Users can view their own role" ON public.user_roles
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can manage all roles" ON public.user_roles
  FOR ALL USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- PRODUCTS POLICIES
-- =============================================

CREATE POLICY "Public can view active products" ON public.products
  FOR SELECT USING (is_active = true);

CREATE POLICY "Admins can manage products" ON public.products
  FOR ALL USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- STOREFRONT PRODUCTS POLICIES
-- =============================================

CREATE POLICY "Users can manage their own storefront products" ON public.storefront_products
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all storefront products" ON public.storefront_products
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Public can view active storefront products safely" ON public.storefront_products
  FOR SELECT USING (
    is_active = true AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = storefront_products.user_id
      AND p.is_active = true
      AND p.user_status = 'approved'
    )
  );

-- =============================================
-- ORDERS POLICIES
-- =============================================

CREATE POLICY "Users can view their own orders" ON public.orders
  FOR SELECT USING (auth.uid() = affiliate_user_id);

CREATE POLICY "Users can create orders for their products" ON public.orders
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM storefront_products sp
      WHERE sp.id = orders.storefront_product_id
      AND sp.user_id = orders.affiliate_user_id
    )
  );

CREATE POLICY "Users can update their own orders" ON public.orders
  FOR UPDATE USING (auth.uid() = affiliate_user_id) WITH CHECK (auth.uid() = affiliate_user_id);

CREATE POLICY "Admins can manage all orders" ON public.orders
  FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Public order tracking
CREATE POLICY "Public can view order by order number" ON public.orders
  FOR SELECT USING (true);

-- =============================================
-- KYC SUBMISSIONS POLICIES
-- =============================================

CREATE POLICY "Users can view their own KYC" ON public.kyc_submissions
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can submit KYC" ON public.kyc_submissions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update rejected KYC" ON public.kyc_submissions
  FOR UPDATE USING (auth.uid() = user_id AND status = 'rejected');

CREATE POLICY "Admins can view all KYC" ON public.kyc_submissions
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update KYC" ON public.kyc_submissions
  FOR UPDATE USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can delete KYC" ON public.kyc_submissions
  FOR DELETE USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- WALLET TRANSACTIONS POLICIES
-- =============================================

CREATE POLICY "Users can view their own transactions" ON public.wallet_transactions
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own transactions" ON public.wallet_transactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all transactions" ON public.wallet_transactions
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert wallet transactions" ON public.wallet_transactions
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- PAYOUT REQUESTS POLICIES
-- =============================================

CREATE POLICY "Users can view their own payout requests" ON public.payout_requests
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own payout requests" ON public.payout_requests
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can manage all payout requests" ON public.payout_requests
  FOR ALL USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- PAYOUT STATUS HISTORY POLICIES
-- =============================================

CREATE POLICY "Users can view their own payout history" ON public.payout_status_history
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM payout_requests pr
      WHERE pr.id = payout_status_history.payout_id
      AND pr.user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can view all payout history" ON public.payout_status_history
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert payout history" ON public.payout_status_history
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- CHAT MESSAGES POLICIES
-- =============================================

CREATE POLICY "Users can view their own messages" ON public.chat_messages
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can send messages" ON public.chat_messages
  FOR INSERT WITH CHECK (auth.uid() = user_id AND sender_role = 'user');

CREATE POLICY "Users can update their messages" ON public.chat_messages
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all messages" ON public.chat_messages
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can send messages" ON public.chat_messages
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin') AND sender_role = 'admin');

CREATE POLICY "Admins can update messages" ON public.chat_messages
  FOR UPDATE USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- CHAT RATINGS POLICIES
-- =============================================

CREATE POLICY "Users can view their own ratings" ON public.chat_ratings
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own ratings" ON public.chat_ratings
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all ratings" ON public.chat_ratings
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- CHAT CUSTOMER NAMES POLICIES
-- =============================================

CREATE POLICY "Users can view their own chat name" ON public.chat_customer_names
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own chat name" ON public.chat_customer_names
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all chat names" ON public.chat_customer_names
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert chat names" ON public.chat_customer_names
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update chat names" ON public.chat_customer_names
  FOR UPDATE USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can delete chat names" ON public.chat_customer_names
  FOR DELETE USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- INDIAN NAMES POLICIES
-- =============================================

CREATE POLICY "Anyone can read active indian names" ON public.indian_names
  FOR SELECT USING (is_active = true);

CREATE POLICY "Admins can manage indian names" ON public.indian_names
  FOR ALL USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- ORDER CHAT MESSAGES POLICIES
-- =============================================

CREATE POLICY "Users can view order chat messages" ON public.order_chat_messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM orders o
      WHERE o.id = order_chat_messages.order_id
      AND o.affiliate_user_id = auth.uid()
    )
  );

CREATE POLICY "Users can send order chat messages" ON public.order_chat_messages
  FOR INSERT WITH CHECK (
    sender_type = 'user'
    AND sender_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM orders o
      WHERE o.id = order_chat_messages.order_id
      AND o.affiliate_user_id = auth.uid()
    )
  );

CREATE POLICY "Users can mark messages as read" ON public.order_chat_messages
  FOR UPDATE USING (
    sender_type = 'customer'
    AND EXISTS (
      SELECT 1 FROM orders o
      WHERE o.id = order_chat_messages.order_id
      AND o.affiliate_user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can view all order chat messages" ON public.order_chat_messages
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can send customer messages" ON public.order_chat_messages
  FOR INSERT WITH CHECK (
    has_role(auth.uid(), 'admin')
    AND sender_type = 'customer'
    AND admin_id = auth.uid()
  );

CREATE POLICY "Admins can update order chat messages" ON public.order_chat_messages
  FOR UPDATE USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- ORDER CHAT QUICK REPLIES POLICIES
-- =============================================

CREATE POLICY "Users can view active quick replies" ON public.order_chat_quick_replies
  FOR SELECT USING (is_active = true);

CREATE POLICY "Admins can manage quick replies" ON public.order_chat_quick_replies
  FOR ALL USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- ORDER CHAT AUDIT LOGS POLICIES
-- =============================================

CREATE POLICY "Admins can view order chat audit logs" ON public.order_chat_audit_logs
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert order chat audit logs" ON public.order_chat_audit_logs
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- ORDER CUSTOMER NAMES POLICIES
-- =============================================

CREATE POLICY "Users can view order customer names" ON public.order_customer_names
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM orders o
      WHERE o.id = order_customer_names.order_id
      AND o.affiliate_user_id = auth.uid()
    )
  );

CREATE POLICY "Users can insert order customer names for their orders" ON public.order_customer_names
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM orders o
      WHERE o.id = order_customer_names.order_id
      AND o.affiliate_user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can manage order customer names" ON public.order_customer_names
  FOR ALL USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- PLATFORM SETTINGS POLICIES
-- =============================================

CREATE POLICY "Public can read non-sensitive settings" ON public.platform_settings
  FOR SELECT USING (
    key !~~ '%_secret%'
    AND key !~~ '%_key%'
    AND key !~~ '%_salt%'
    AND key !~~ '%api_key%'
  );

CREATE POLICY "Admins can read all settings" ON public.platform_settings
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can manage settings" ON public.platform_settings
  FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- AUDIT LOGS POLICIES
-- =============================================

CREATE POLICY "Admins can view all audit logs" ON public.audit_logs
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert audit logs" ON public.audit_logs
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- IP LOGS POLICIES
-- =============================================

CREATE POLICY "Users can insert their own IP logs" ON public.ip_logs
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all IP logs" ON public.ip_logs
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

-- =============================================
-- FORCE LOGOUT EVENTS POLICIES
-- =============================================

CREATE POLICY "Users can view their own logout events" ON public.force_logout_events
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can insert force logout events" ON public.force_logout_events
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'));

-- =============================================
-- OTP VERIFICATIONS POLICIES
-- =============================================

CREATE POLICY "Users can view own OTP verifications" ON public.otp_verifications
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create OTP verifications" ON public.otp_verifications
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own OTP verifications" ON public.otp_verifications
  FOR UPDATE USING (auth.uid() = user_id);
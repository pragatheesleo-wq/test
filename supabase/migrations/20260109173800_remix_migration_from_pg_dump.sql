CREATE EXTENSION IF NOT EXISTS "pg_cron";
CREATE EXTENSION IF NOT EXISTS "pg_graphql";
CREATE EXTENSION IF NOT EXISTS "pg_net";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";
CREATE EXTENSION IF NOT EXISTS "plpgsql";
CREATE EXTENSION IF NOT EXISTS "supabase_vault";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";
BEGIN;

--
-- PostgreSQL database dump
--


-- Dumped from database version 17.6
-- Dumped by pg_dump version 18.1

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--



--
-- Name: app_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.app_role AS ENUM (
    'admin',
    'user'
);


--
-- Name: kyc_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.kyc_status AS ENUM (
    'not_submitted',
    'submitted',
    'approved',
    'rejected'
);


--
-- Name: order_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.order_status AS ENUM (
    'pending_payment',
    'paid_by_user',
    'processing',
    'completed',
    'cancelled'
);


--
-- Name: user_level; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_level AS ENUM (
    'bronze',
    'silver',
    'gold'
);


--
-- Name: user_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_status AS ENUM (
    'pending',
    'approved',
    'disabled'
);


--
-- Name: create_audit_log(text, text, uuid, uuid, uuid, jsonb, jsonb, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_audit_log(_action_type text, _entity_type text, _entity_id uuid, _user_id uuid, _admin_id uuid, _old_value jsonb DEFAULT NULL::jsonb, _new_value jsonb DEFAULT NULL::jsonb, _reason text DEFAULT NULL::text, _metadata jsonb DEFAULT '{}'::jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  log_id uuid;
BEGIN
  INSERT INTO public.audit_logs (action_type, entity_type, entity_id, user_id, admin_id, old_value, new_value, reason, metadata)
  VALUES (_action_type, _entity_type, _entity_id, _user_id, _admin_id, _old_value, _new_value, _reason, _metadata)
  RETURNING id INTO log_id;
  
  RETURN log_id;
END;
$$;


--
-- Name: credit_wallet_on_order_completed(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.credit_wallet_on_order_completed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  auto_credit_enabled text;
  order_total numeric;
  already_credited boolean;
BEGIN
  -- Only act when status transitions to 'completed'
  IF (TG_OP = 'UPDATE')
     AND (NEW.status = 'completed')
     AND (OLD.status IS DISTINCT FROM 'completed') THEN

    SELECT value
      INTO auto_credit_enabled
      FROM public.platform_settings
     WHERE key = 'auto_credit_on_complete';

    IF COALESCE(auto_credit_enabled, 'false') <> 'true' THEN
      RETURN NEW;
    END IF;

    -- Idempotency: avoid double-crediting the same order
    SELECT EXISTS (
      SELECT 1
        FROM public.wallet_transactions wt
       WHERE wt.order_id = NEW.id
         AND wt.type = ANY (ARRAY['order_value'::text, 'order_commission'::text])
    ) INTO already_credited;

    IF already_credited THEN
      RETURN NEW;
    END IF;

    order_total := (NEW.selling_price * NEW.quantity);
    order_total := GREATEST(0, COALESCE(order_total, 0));

    IF order_total <= 0 THEN
      RETURN NEW;
    END IF;

    UPDATE public.profiles
       SET wallet_balance = COALESCE(wallet_balance, 0) + order_total
     WHERE user_id = NEW.affiliate_user_id;

    INSERT INTO public.wallet_transactions (user_id, amount, type, description, order_id)
    VALUES (
      NEW.affiliate_user_id,
      order_total,
      'order_value',
      'Order value for order ' || NEW.order_number,
      NEW.id
    );
  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: generate_order_number(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.generate_order_number() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.order_number = 'ORD-' || LPAD(FLOOR(RANDOM() * 1000000)::TEXT, 6, '0');
  RETURN NEW;
END;
$$;


--
-- Name: get_affiliate_orders_masked(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_affiliate_orders_masked() RETURNS TABLE(id uuid, order_number text, status public.order_status, quantity integer, selling_price numeric, base_price numeric, created_at timestamp with time zone, updated_at timestamp with time zone, paid_at timestamp with time zone, completed_at timestamp with time zone, payment_link text, payment_link_clicked_at timestamp with time zone, storefront_product_id uuid, affiliate_user_id uuid, customer_name_masked text, customer_email_masked text, customer_phone_masked text, customer_address_masked text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  caller_id uuid;
  is_admin boolean;
BEGIN
  caller_id := auth.uid();
  
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  
  -- Check if user is admin
  is_admin := public.has_role(caller_id, 'admin');
  
  RETURN QUERY
  SELECT 
    o.id,
    o.order_number,
    o.status,
    o.quantity,
    o.selling_price,
    o.base_price,
    o.created_at,
    o.updated_at,
    o.paid_at,
    o.completed_at,
    o.payment_link,
    o.payment_link_clicked_at,
    o.storefront_product_id,
    o.affiliate_user_id,
    -- For admins, show full data; for affiliates, mask the data
    CASE 
      WHEN is_admin THEN o.customer_name
      ELSE LEFT(o.customer_name, 1) || '***' || COALESCE(' ' || LEFT(SPLIT_PART(o.customer_name, ' ', 2), 1) || '***', '')
    END as customer_name_masked,
    CASE 
      WHEN is_admin THEN o.customer_email
      ELSE REGEXP_REPLACE(o.customer_email, '^(.{2})[^@]+', '\1***')
    END as customer_email_masked,
    CASE 
      WHEN is_admin THEN o.customer_phone
      WHEN o.customer_phone IS NULL THEN NULL
      ELSE '***-***-' || RIGHT(o.customer_phone, 4)
    END as customer_phone_masked,
    CASE 
      WHEN is_admin THEN o.customer_address
      ELSE '[Address hidden for privacy]'
    END as customer_address_masked
  FROM orders o
  WHERE 
    -- Admins can see all orders, affiliates only their own
    (is_admin OR o.affiliate_user_id = caller_id);
END;
$$;


--
-- Name: get_kyc_status(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_kyc_status(_user_id uuid) RETURNS public.kyc_status
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT COALESCE(
    (SELECT status FROM public.kyc_submissions WHERE user_id = _user_id),
    'not_submitted'::kyc_status
  )
$$;


--
-- Name: get_public_storefront_profile(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_public_storefront_profile(_slug text) RETURNS TABLE(user_id uuid, storefront_name text, storefront_slug text, storefront_banner text, display_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT 
    p.user_id,
    p.storefront_name,
    p.storefront_slug,
    p.storefront_banner,
    p.name as display_name
  FROM public.profiles p
  WHERE p.storefront_slug = _slug
  LIMIT 1
$$;


--
-- Name: get_user_commission_rate(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_user_commission_rate(_user_id uuid) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT COALESCE(
    (SELECT commission_override FROM public.profiles WHERE user_id = _user_id),
    (SELECT value::numeric FROM public.platform_settings WHERE key = 'commission_rate'),
    100
  )
$$;


--
-- Name: get_user_role(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_user_role(_user_id uuid) RETURNS public.app_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT role
  FROM public.user_roles
  WHERE user_id = _user_id
  LIMIT 1
$$;


--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.profiles (user_id, email, name, user_status, is_active)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    'pending',
    true
  );
  
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user');
  
  RETURN NEW;
END;
$$;


--
-- Name: has_role(uuid, public.app_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
$$;


--
-- Name: is_kyc_approved(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_kyc_approved(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.kyc_submissions 
    WHERE user_id = _user_id 
    AND status = 'approved'
  )
$$;


--
-- Name: is_user_approved(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_user_approved(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles 
    WHERE user_id = _user_id 
    AND user_status = 'approved'
  )
$$;


--
-- Name: protect_profile_fields(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_profile_fields() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  -- Check if this is an admin
  IF public.has_role(auth.uid(), 'admin') THEN
    -- Admins can update anything
    RETURN NEW;
  END IF;
  
  -- For non-admin users, prevent changes to protected fields
  IF NEW.user_status IS DISTINCT FROM OLD.user_status THEN
    RAISE EXCEPTION 'You are not allowed to modify user_status';
  END IF;
  
  IF NEW.wallet_balance IS DISTINCT FROM OLD.wallet_balance THEN
    RAISE EXCEPTION 'You are not allowed to modify wallet_balance';
  END IF;
  
  IF NEW.commission_override IS DISTINCT FROM OLD.commission_override THEN
    RAISE EXCEPTION 'You are not allowed to modify commission_override';
  END IF;
  
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'You are not allowed to modify is_active';
  END IF;
  
  RETURN NEW;
END;
$$;


--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


--
-- Name: validate_kyc_submission(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_kyc_submission() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
BEGIN
  -- Validate Aadhaar number (must be exactly 12 digits)
  IF NEW.aadhaar_number !~ '^[0-9]{12}$' THEN
    RAISE EXCEPTION 'Invalid Aadhaar number format. Must be exactly 12 digits.';
  END IF;
  
  -- Validate PAN number (format: 5 letters, 4 digits, 1 letter)
  IF NEW.pan_number !~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$' THEN
    RAISE EXCEPTION 'Invalid PAN format. Must be 5 uppercase letters, 4 digits, 1 uppercase letter.';
  END IF;
  
  -- Validate date of birth (must be in the past and after 1900)
  IF NEW.date_of_birth >= CURRENT_DATE THEN
    RAISE EXCEPTION 'Date of birth must be in the past.';
  END IF;
  
  IF NEW.date_of_birth < '1900-01-01'::date THEN
    RAISE EXCEPTION 'Invalid date of birth.';
  END IF;
  
  -- Validate first and last name (not empty, reasonable length)
  IF LENGTH(TRIM(NEW.first_name)) < 1 OR LENGTH(NEW.first_name) > 100 THEN
    RAISE EXCEPTION 'First name must be between 1 and 100 characters.';
  END IF;
  
  IF LENGTH(TRIM(NEW.last_name)) < 1 OR LENGTH(NEW.last_name) > 100 THEN
    RAISE EXCEPTION 'Last name must be between 1 and 100 characters.';
  END IF;
  
  RETURN NEW;
END;
$_$;


SET default_table_access_method = heap;

--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    action_type text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid,
    user_id uuid,
    admin_id uuid,
    old_value jsonb,
    new_value jsonb,
    reason text,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: chat_customer_names; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_customer_names (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    indian_name_id uuid NOT NULL,
    assigned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    sender_role text NOT NULL,
    message text NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chat_messages_sender_role_check CHECK ((sender_role = ANY (ARRAY['user'::text, 'admin'::text])))
);

ALTER TABLE ONLY public.chat_messages REPLICA IDENTITY FULL;


--
-- Name: chat_ratings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_ratings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    rating integer NOT NULL,
    feedback text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chat_ratings_rating_check CHECK (((rating >= 1) AND (rating <= 5)))
);


--
-- Name: force_logout_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.force_logout_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    reason text NOT NULL,
    triggered_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: indian_names; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.indian_names (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid
);


--
-- Name: ip_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ip_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    ip_address text NOT NULL,
    action_type text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    country text,
    city text,
    region text
);


--
-- Name: kyc_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kyc_submissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    date_of_birth date NOT NULL,
    aadhaar_number text NOT NULL,
    pan_number text NOT NULL,
    aadhaar_front_url text NOT NULL,
    aadhaar_back_url text NOT NULL,
    pan_document_url text NOT NULL,
    status public.kyc_status DEFAULT 'submitted'::public.kyc_status NOT NULL,
    rejection_reason text,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp with time zone,
    reviewed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    bank_statement_url text,
    face_image_url text,
    mobile_number text
);

ALTER TABLE ONLY public.kyc_submissions FORCE ROW LEVEL SECURITY;


--
-- Name: order_chat_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_chat_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    action text NOT NULL,
    message_id uuid,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: order_chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    sender_type text NOT NULL,
    sender_user_id uuid,
    admin_id uuid,
    message text NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_chat_messages_sender_type_check CHECK ((sender_type = ANY (ARRAY['user'::text, 'customer'::text, 'system'::text])))
);


--
-- Name: order_chat_quick_replies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_chat_quick_replies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    category text DEFAULT 'general'::text,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: order_customer_names; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_customer_names (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    indian_name_id uuid NOT NULL,
    assigned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_number text NOT NULL,
    storefront_product_id uuid NOT NULL,
    affiliate_user_id uuid NOT NULL,
    customer_name text NOT NULL,
    customer_email text NOT NULL,
    customer_phone text,
    customer_address text NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    selling_price numeric(10,2) NOT NULL,
    base_price numeric(10,2) NOT NULL,
    status public.order_status DEFAULT 'pending_payment'::public.order_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paid_at timestamp with time zone,
    completed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    payment_link text,
    payment_link_updated_at timestamp with time zone,
    payment_link_updated_by uuid,
    payment_link_clicked_at timestamp with time zone,
    payment_proof_url text
);


--
-- Name: otp_verifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.otp_verifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    mobile_number text NOT NULL,
    otp_code text NOT NULL,
    purpose text DEFAULT 'kyc_mobile'::text NOT NULL,
    is_verified boolean DEFAULT false NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payout_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payout_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount numeric NOT NULL,
    payment_method text DEFAULT 'bank_transfer'::text NOT NULL,
    payment_details jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    admin_notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    processed_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.payout_requests REPLICA IDENTITY FULL;


--
-- Name: payout_status_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payout_status_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    payout_id uuid NOT NULL,
    old_status text,
    new_status text NOT NULL,
    changed_by uuid,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: platform_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    base_price numeric(10,2) NOT NULL,
    stock integer DEFAULT 0 NOT NULL,
    sku text NOT NULL,
    image_url text,
    category text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.products REPLICA IDENTITY FULL;


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    storefront_slug text,
    storefront_name text,
    wallet_balance numeric(10,2) DEFAULT 0.00 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_status public.user_status DEFAULT 'pending'::public.user_status NOT NULL,
    commission_override numeric,
    storefront_banner text DEFAULT 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1920&h=400&fit=crop'::text,
    user_level public.user_level DEFAULT 'bronze'::public.user_level NOT NULL,
    saved_payment_details jsonb DEFAULT '{}'::jsonb,
    last_ip_address text,
    last_login_at timestamp with time zone
);

ALTER TABLE ONLY public.profiles REPLICA IDENTITY FULL;


--
-- Name: storefront_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storefront_products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    user_id uuid NOT NULL,
    selling_price numeric(10,2) NOT NULL,
    custom_description text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.storefront_products REPLICA IDENTITY FULL;


--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    role public.app_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: wallet_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount numeric(10,2) NOT NULL,
    type text NOT NULL,
    description text,
    order_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wallet_transactions_type_check CHECK ((type = ANY (ARRAY['deposit'::text, 'payment'::text, 'refund'::text, 'order_commission'::text, 'order_value'::text, 'payout'::text, 'payout_approved'::text, 'payout_completed'::text, 'payout_refund'::text, 'payout_reverted'::text, 'credit'::text, 'debit'::text, 'adjustment'::text])))
);

ALTER TABLE ONLY public.wallet_transactions REPLICA IDENTITY FULL;


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: chat_customer_names chat_customer_names_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_customer_names
    ADD CONSTRAINT chat_customer_names_pkey PRIMARY KEY (id);


--
-- Name: chat_customer_names chat_customer_names_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_customer_names
    ADD CONSTRAINT chat_customer_names_user_id_key UNIQUE (user_id);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: chat_ratings chat_ratings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_ratings
    ADD CONSTRAINT chat_ratings_pkey PRIMARY KEY (id);


--
-- Name: force_logout_events force_logout_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.force_logout_events
    ADD CONSTRAINT force_logout_events_pkey PRIMARY KEY (id);


--
-- Name: indian_names indian_names_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.indian_names
    ADD CONSTRAINT indian_names_name_key UNIQUE (name);


--
-- Name: indian_names indian_names_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.indian_names
    ADD CONSTRAINT indian_names_pkey PRIMARY KEY (id);


--
-- Name: ip_logs ip_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ip_logs
    ADD CONSTRAINT ip_logs_pkey PRIMARY KEY (id);


--
-- Name: kyc_submissions kyc_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kyc_submissions
    ADD CONSTRAINT kyc_submissions_pkey PRIMARY KEY (id);


--
-- Name: kyc_submissions kyc_submissions_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kyc_submissions
    ADD CONSTRAINT kyc_submissions_user_id_key UNIQUE (user_id);


--
-- Name: order_chat_audit_logs order_chat_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_chat_audit_logs
    ADD CONSTRAINT order_chat_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: order_chat_messages order_chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_chat_messages
    ADD CONSTRAINT order_chat_messages_pkey PRIMARY KEY (id);


--
-- Name: order_chat_quick_replies order_chat_quick_replies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_chat_quick_replies
    ADD CONSTRAINT order_chat_quick_replies_pkey PRIMARY KEY (id);


--
-- Name: order_customer_names order_customer_names_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_customer_names
    ADD CONSTRAINT order_customer_names_order_id_key UNIQUE (order_id);


--
-- Name: order_customer_names order_customer_names_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_customer_names
    ADD CONSTRAINT order_customer_names_pkey PRIMARY KEY (id);


--
-- Name: orders orders_order_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_order_number_key UNIQUE (order_number);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: otp_verifications otp_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.otp_verifications
    ADD CONSTRAINT otp_verifications_pkey PRIMARY KEY (id);


--
-- Name: payout_requests payout_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_requests
    ADD CONSTRAINT payout_requests_pkey PRIMARY KEY (id);


--
-- Name: payout_status_history payout_status_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_status_history
    ADD CONSTRAINT payout_status_history_pkey PRIMARY KEY (id);


--
-- Name: platform_settings platform_settings_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_settings
    ADD CONSTRAINT platform_settings_key_key UNIQUE (key);


--
-- Name: platform_settings platform_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_settings
    ADD CONSTRAINT platform_settings_pkey PRIMARY KEY (id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: products products_sku_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_sku_key UNIQUE (sku);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_storefront_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_storefront_slug_key UNIQUE (storefront_slug);


--
-- Name: profiles profiles_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_user_id_key UNIQUE (user_id);


--
-- Name: storefront_products storefront_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storefront_products
    ADD CONSTRAINT storefront_products_pkey PRIMARY KEY (id);


--
-- Name: storefront_products storefront_products_product_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storefront_products
    ADD CONSTRAINT storefront_products_product_id_user_id_key UNIQUE (product_id, user_id);


--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (id);


--
-- Name: user_roles user_roles_user_id_role_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_role_key UNIQUE (user_id, role);


--
-- Name: wallet_transactions wallet_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_pkey PRIMARY KEY (id);


--
-- Name: idx_chat_customer_names_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chat_customer_names_user_id ON public.chat_customer_names USING btree (user_id);


--
-- Name: idx_chat_ratings_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chat_ratings_created_at ON public.chat_ratings USING btree (created_at DESC);


--
-- Name: idx_chat_ratings_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chat_ratings_user_id ON public.chat_ratings USING btree (user_id);


--
-- Name: idx_ip_logs_action_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ip_logs_action_type ON public.ip_logs USING btree (action_type);


--
-- Name: idx_ip_logs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ip_logs_created_at ON public.ip_logs USING btree (created_at DESC);


--
-- Name: idx_ip_logs_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ip_logs_user_created ON public.ip_logs USING btree (user_id, created_at DESC);


--
-- Name: idx_ip_logs_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ip_logs_user_id ON public.ip_logs USING btree (user_id);


--
-- Name: idx_order_chat_messages_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_order_chat_messages_created_at ON public.order_chat_messages USING btree (created_at);


--
-- Name: idx_order_chat_messages_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_order_chat_messages_order_id ON public.order_chat_messages USING btree (order_id);


--
-- Name: idx_otp_verifications_mobile; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_otp_verifications_mobile ON public.otp_verifications USING btree (mobile_number);


--
-- Name: idx_otp_verifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_otp_verifications_user_id ON public.otp_verifications USING btree (user_id);


--
-- Name: idx_payout_status_history_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payout_status_history_created_at ON public.payout_status_history USING btree (created_at DESC);


--
-- Name: idx_payout_status_history_payout_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payout_status_history_payout_id ON public.payout_status_history USING btree (payout_id);


--
-- Name: profiles protect_profile_fields_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER protect_profile_fields_trigger BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.protect_profile_fields();


--
-- Name: orders set_order_number; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_order_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.generate_order_number();


--
-- Name: orders trg_credit_wallet_on_order_completed; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_credit_wallet_on_order_completed AFTER UPDATE OF status ON public.orders FOR EACH ROW WHEN (((new.status = 'completed'::public.order_status) AND (old.status IS DISTINCT FROM 'completed'::public.order_status))) EXECUTE FUNCTION public.credit_wallet_on_order_completed();


--
-- Name: kyc_submissions update_kyc_submissions_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_kyc_submissions_updated_at BEFORE UPDATE ON public.kyc_submissions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: order_chat_quick_replies update_order_chat_quick_replies_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_order_chat_quick_replies_updated_at BEFORE UPDATE ON public.order_chat_quick_replies FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: orders update_orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: payout_requests update_payout_requests_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_payout_requests_updated_at BEFORE UPDATE ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: platform_settings update_platform_settings_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_platform_settings_updated_at BEFORE UPDATE ON public.platform_settings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: products update_products_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_products_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: profiles update_profiles_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: storefront_products update_storefront_products_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_storefront_products_updated_at BEFORE UPDATE ON public.storefront_products FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: kyc_submissions validate_kyc_before_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER validate_kyc_before_insert BEFORE INSERT OR UPDATE ON public.kyc_submissions FOR EACH ROW EXECUTE FUNCTION public.validate_kyc_submission();


--
-- Name: chat_customer_names chat_customer_names_indian_name_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_customer_names
    ADD CONSTRAINT chat_customer_names_indian_name_id_fkey FOREIGN KEY (indian_name_id) REFERENCES public.indian_names(id) ON DELETE RESTRICT;


--
-- Name: order_chat_audit_logs order_chat_audit_logs_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_chat_audit_logs
    ADD CONSTRAINT order_chat_audit_logs_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.order_chat_messages(id);


--
-- Name: order_chat_audit_logs order_chat_audit_logs_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_chat_audit_logs
    ADD CONSTRAINT order_chat_audit_logs_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: order_chat_messages order_chat_messages_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_chat_messages
    ADD CONSTRAINT order_chat_messages_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: order_customer_names order_customer_names_indian_name_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_customer_names
    ADD CONSTRAINT order_customer_names_indian_name_id_fkey FOREIGN KEY (indian_name_id) REFERENCES public.indian_names(id);


--
-- Name: order_customer_names order_customer_names_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_customer_names
    ADD CONSTRAINT order_customer_names_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: orders orders_affiliate_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_affiliate_user_id_fkey FOREIGN KEY (affiliate_user_id) REFERENCES auth.users(id);


--
-- Name: orders orders_storefront_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_storefront_product_id_fkey FOREIGN KEY (storefront_product_id) REFERENCES public.storefront_products(id);


--
-- Name: payout_status_history payout_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_status_history
    ADD CONSTRAINT payout_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES auth.users(id);


--
-- Name: payout_status_history payout_status_history_payout_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_status_history
    ADD CONSTRAINT payout_status_history_payout_id_fkey FOREIGN KEY (payout_id) REFERENCES public.payout_requests(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: storefront_products storefront_products_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storefront_products
    ADD CONSTRAINT storefront_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;


--
-- Name: storefront_products storefront_products_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storefront_products
    ADD CONSTRAINT storefront_products_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: wallet_transactions wallet_transactions_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: wallet_transactions wallet_transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: kyc_submissions Admins can delete KYC; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can delete KYC" ON public.kyc_submissions FOR DELETE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_customer_names Admins can delete chat names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can delete chat names" ON public.chat_customer_names FOR DELETE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: audit_logs Admins can insert audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert audit logs" ON public.audit_logs FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_customer_names Admins can insert chat names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert chat names" ON public.chat_customer_names FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: force_logout_events Admins can insert force logout events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert force logout events" ON public.force_logout_events FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_chat_audit_logs Admins can insert order chat audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert order chat audit logs" ON public.order_chat_audit_logs FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payout_status_history Admins can insert payout history; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert payout history" ON public.payout_status_history FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_transactions Admins can insert wallet transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert wallet transactions" ON public.wallet_transactions FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: orders Admins can manage all orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage all orders" ON public.orders TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payout_requests Admins can manage all payout requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage all payout requests" ON public.payout_requests USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_roles Admins can manage all roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage all roles" ON public.user_roles USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: indian_names Admins can manage indian names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage indian names" ON public.indian_names USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_customer_names Admins can manage order customer names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage order customer names" ON public.order_customer_names USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: products Admins can manage products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage products" ON public.products USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_chat_quick_replies Admins can manage quick replies; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage quick replies" ON public.order_chat_quick_replies USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_settings Admins can manage settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage settings" ON public.platform_settings TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_settings Admins can read all settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can read all settings" ON public.platform_settings FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_chat_messages Admins can send customer messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can send customer messages" ON public.order_chat_messages FOR INSERT WITH CHECK ((public.has_role(auth.uid(), 'admin'::public.app_role) AND (sender_type = 'customer'::text) AND (admin_id = auth.uid())));


--
-- Name: chat_messages Admins can send messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can send messages" ON public.chat_messages FOR INSERT WITH CHECK ((public.has_role(auth.uid(), 'admin'::public.app_role) AND (sender_role = 'admin'::text)));


--
-- Name: kyc_submissions Admins can update KYC; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update KYC" ON public.kyc_submissions FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: profiles Admins can update all profiles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update all profiles" ON public.profiles FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_customer_names Admins can update chat names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update chat names" ON public.chat_customer_names FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_messages Admins can update messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update messages" ON public.chat_messages FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_chat_messages Admins can update order chat messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update order chat messages" ON public.order_chat_messages FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ip_logs Admins can view all IP logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all IP logs" ON public.ip_logs FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: kyc_submissions Admins can view all KYC; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all KYC" ON public.kyc_submissions FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: audit_logs Admins can view all audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all audit logs" ON public.audit_logs FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_customer_names Admins can view all chat names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all chat names" ON public.chat_customer_names FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_messages Admins can view all messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all messages" ON public.chat_messages FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_chat_messages Admins can view all order chat messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all order chat messages" ON public.order_chat_messages FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payout_status_history Admins can view all payout history; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all payout history" ON public.payout_status_history FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: profiles Admins can view all profiles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all profiles" ON public.profiles FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_ratings Admins can view all ratings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all ratings" ON public.chat_ratings FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: storefront_products Admins can view all storefront products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all storefront products" ON public.storefront_products FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_transactions Admins can view all transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all transactions" ON public.wallet_transactions FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: order_chat_audit_logs Admins can view order chat audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view order chat audit logs" ON public.order_chat_audit_logs FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: indian_names Anyone can read active indian names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone can read active indian names" ON public.indian_names FOR SELECT USING ((is_active = true));


--
-- Name: products Authenticated users can view active products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated users can view active products" ON public.products FOR SELECT TO authenticated USING ((is_active = true));


--
-- Name: audit_logs Only admins can insert audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Only admins can insert audit logs" ON public.audit_logs FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_settings Public can read non-sensitive settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Public can read non-sensitive settings" ON public.platform_settings FOR SELECT USING (((key !~~ '%_secret%'::text) AND (key !~~ '%_key%'::text) AND (key !~~ '%_salt%'::text) AND (key !~~ '%api_key%'::text)));


--
-- Name: products Public can view active products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Public can view active products" ON public.products FOR SELECT TO anon USING ((is_active = true));


--
-- Name: storefront_products Public can view active storefront products safely; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Public can view active storefront products safely" ON public.storefront_products FOR SELECT USING (((is_active = true) AND (EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.user_id = storefront_products.user_id) AND (p.is_active = true) AND (p.user_status = 'approved'::public.user_status))))));


--
-- Name: chat_messages Require authentication for chat_messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Require authentication for chat_messages" ON public.chat_messages TO anon USING (false) WITH CHECK (false);


--
-- Name: otp_verifications Users can create OTP verifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create OTP verifications" ON public.otp_verifications FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: orders Users can create orders for their products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create orders for their products" ON public.orders FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.storefront_products sp
  WHERE ((sp.id = orders.storefront_product_id) AND (sp.user_id = orders.affiliate_user_id)))));


--
-- Name: payout_requests Users can create their own payout requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own payout requests" ON public.payout_requests FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: chat_ratings Users can create their own ratings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own ratings" ON public.chat_ratings FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: wallet_transactions Users can create their own transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own transactions" ON public.wallet_transactions FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: order_customer_names Users can insert order customer names for their orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can insert order customer names for their orders" ON public.order_customer_names FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_customer_names.order_id) AND (o.affiliate_user_id = auth.uid())))));


--
-- Name: ip_logs Users can insert their own IP logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can insert their own IP logs" ON public.ip_logs FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: chat_customer_names Users can insert their own chat name; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can insert their own chat name" ON public.chat_customer_names FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: storefront_products Users can manage their own storefront products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can manage their own storefront products" ON public.storefront_products USING ((auth.uid() = user_id));


--
-- Name: order_chat_messages Users can mark messages as read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can mark messages as read" ON public.order_chat_messages FOR UPDATE USING (((sender_type = 'customer'::text) AND (EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_chat_messages.order_id) AND (o.affiliate_user_id = auth.uid()))))));


--
-- Name: chat_messages Users can send messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can send messages" ON public.chat_messages FOR INSERT WITH CHECK (((auth.uid() = user_id) AND (sender_role = 'user'::text)));


--
-- Name: order_chat_messages Users can send order chat messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can send order chat messages" ON public.order_chat_messages FOR INSERT WITH CHECK (((sender_type = 'user'::text) AND (sender_user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_chat_messages.order_id) AND (o.affiliate_user_id = auth.uid()))))));


--
-- Name: kyc_submissions Users can submit KYC; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can submit KYC" ON public.kyc_submissions FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: otp_verifications Users can update own OTP verifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update own OTP verifications" ON public.otp_verifications FOR UPDATE USING ((auth.uid() = user_id));


--
-- Name: kyc_submissions Users can update rejected KYC; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update rejected KYC" ON public.kyc_submissions FOR UPDATE USING (((auth.uid() = user_id) AND (status = 'rejected'::public.kyc_status)));


--
-- Name: chat_messages Users can update their messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their messages" ON public.chat_messages FOR UPDATE USING ((auth.uid() = user_id));


--
-- Name: orders Users can update their own orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own orders" ON public.orders FOR UPDATE TO authenticated USING ((auth.uid() = affiliate_user_id)) WITH CHECK ((auth.uid() = affiliate_user_id));


--
-- Name: profiles Users can update their own profile safely; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own profile safely" ON public.profiles FOR UPDATE TO authenticated USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));


--
-- Name: order_chat_quick_replies Users can view active quick replies; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view active quick replies" ON public.order_chat_quick_replies FOR SELECT USING ((is_active = true));


--
-- Name: order_chat_messages Users can view order chat messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view order chat messages" ON public.order_chat_messages FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_chat_messages.order_id) AND (o.affiliate_user_id = auth.uid())))));


--
-- Name: order_customer_names Users can view order customer names; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view order customer names" ON public.order_customer_names FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_customer_names.order_id) AND (o.affiliate_user_id = auth.uid())))));


--
-- Name: otp_verifications Users can view own OTP verifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own OTP verifications" ON public.otp_verifications FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: kyc_submissions Users can view their own KYC; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own KYC" ON public.kyc_submissions FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: chat_customer_names Users can view their own chat name; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own chat name" ON public.chat_customer_names FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: force_logout_events Users can view their own logout events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own logout events" ON public.force_logout_events FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: chat_messages Users can view their own messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own messages" ON public.chat_messages FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: orders Users can view their own orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own orders" ON public.orders FOR SELECT TO authenticated USING ((auth.uid() = affiliate_user_id));


--
-- Name: payout_status_history Users can view their own payout history; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own payout history" ON public.payout_status_history FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.payout_requests pr
  WHERE ((pr.id = payout_status_history.payout_id) AND (pr.user_id = auth.uid())))));


--
-- Name: payout_requests Users can view their own payout requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own payout requests" ON public.payout_requests FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: profiles Users can view their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own profile" ON public.profiles FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: chat_ratings Users can view their own ratings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own ratings" ON public.chat_ratings FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: user_roles Users can view their own role; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own role" ON public.user_roles FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: wallet_transactions Users can view their own transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own transactions" ON public.wallet_transactions FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: audit_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_customer_names; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_customer_names ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_ratings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_ratings ENABLE ROW LEVEL SECURITY;

--
-- Name: force_logout_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.force_logout_events ENABLE ROW LEVEL SECURITY;

--
-- Name: indian_names; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.indian_names ENABLE ROW LEVEL SECURITY;

--
-- Name: ip_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ip_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: kyc_submissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;

--
-- Name: order_chat_audit_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_chat_audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: order_chat_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_chat_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: order_chat_quick_replies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_chat_quick_replies ENABLE ROW LEVEL SECURITY;

--
-- Name: order_customer_names; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_customer_names ENABLE ROW LEVEL SECURITY;

--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: otp_verifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.otp_verifications ENABLE ROW LEVEL SECURITY;

--
-- Name: payout_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: payout_status_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payout_status_history ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: storefront_products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.storefront_products ENABLE ROW LEVEL SECURITY;

--
-- Name: user_roles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: wallet_transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--




COMMIT;
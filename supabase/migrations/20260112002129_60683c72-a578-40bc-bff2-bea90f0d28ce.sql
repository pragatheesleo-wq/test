-- Add category column to work_types table
ALTER TABLE public.work_types ADD COLUMN category TEXT DEFAULT 'General';
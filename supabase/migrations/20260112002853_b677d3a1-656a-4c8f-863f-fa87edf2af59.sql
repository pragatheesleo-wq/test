-- Add is_default column to work_types table
ALTER TABLE public.work_types ADD COLUMN is_default BOOLEAN DEFAULT false;

-- Create function to ensure only one default work type
CREATE OR REPLACE FUNCTION public.ensure_single_default_work_type()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.is_default = true THEN
    UPDATE public.work_types SET is_default = false WHERE id != NEW.id AND is_default = true;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Create trigger to enforce single default
CREATE TRIGGER ensure_single_default_work_type_trigger
BEFORE INSERT OR UPDATE ON public.work_types
FOR EACH ROW
WHEN (NEW.is_default = true)
EXECUTE FUNCTION public.ensure_single_default_work_type();
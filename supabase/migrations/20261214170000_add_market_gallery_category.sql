ALTER TABLE public.market_sections
  DROP CONSTRAINT market_sections_category_check;

ALTER TABLE public.market_sections
  ADD CONSTRAINT market_sections_category_check
  CHECK (category = ANY (ARRAY['Foire'::text, 'Ventes aux enchères'::text, 'Autre'::text, 'Galerie'::text]));

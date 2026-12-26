-- 010_two_unit_types.sql — Lunja sells two categories for now: Bungalow and Appartement.
--
-- Merges the five seeded categories into two, keeping every physical unit:
--   BUNG-GDN (…101) becomes BUNG "Bungalow"      and receives BUNG-POOL (…102) and BUNG-SEA (…103)
--   APT-GDN  (…104) becomes APT  "Appartement"   and receives APT-SEA (…105)
-- Reservations, holds, blocks, listings and feeds are moved to the kept category; per-category
-- rate and allocation rows of the merged categories are dropped, and the kept categories' rate
-- calendar is recomputed from the new base prices (Appartement 560 MAD, Bungalow 680 MAD).
-- On an empty database (fresh install) every statement is a no-op: bootstrap then creates the two categories.

CREATE TEMP TABLE _type_merge (old_id uuid PRIMARY KEY, new_id uuid NOT NULL) ON COMMIT DROP;
INSERT INTO _type_merge
SELECT m.old_id, m.new_id
FROM (VALUES
  ('10000000-0000-4000-8000-000000000102'::uuid, '10000000-0000-4000-8000-000000000101'::uuid),
  ('10000000-0000-4000-8000-000000000103'::uuid, '10000000-0000-4000-8000-000000000101'::uuid),
  ('10000000-0000-4000-8000-000000000105'::uuid, '10000000-0000-4000-8000-000000000104'::uuid)
) AS m(old_id, new_id)
WHERE EXISTS (SELECT 1 FROM unit_types WHERE id = m.old_id)
  AND EXISTS (SELECT 1 FROM unit_types WHERE id = m.new_id);

UPDATE units               t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;
UPDATE reservations        t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;
UPDATE reservation_items   t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;
UPDATE inventory_holds     t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;
UPDATE availability_blocks t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;
UPDATE channel_listings    t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;
UPDATE ical_feeds          t SET unit_type_id = m.new_id FROM _type_merge m WHERE t.unit_type_id = m.old_id;

-- Rate calendar, allocations and transfers are per category: the merged categories' rows go with them
-- (ON DELETE CASCADE), the kept categories keep theirs.
DELETE FROM unit_types WHERE id IN (SELECT old_id FROM _type_merge);

UPDATE unit_types SET
  code = 'BUNG',
  slug = 'bungalow',
  name_fr = 'Bungalow',
  name_en = 'Bungalow',
  name_ar = 'بنغلاط',
  short_desc_fr = 'Chalet de plain-pied de 75 m², deux chambres et terrasse privée.',
  short_desc_en = 'Single-storey 75 m² chalet with two bedrooms and a private terrace.',
  short_desc_ar = 'شاليه أرضي بمساحة 75 م²، غرفتا نوم وتراس خاص.',
  description_fr = 'Situé au rez-de-chaussée, ce chalet lumineux et spacieux de deux chambres comprend un salon séparé avec canapé confortable et télévision à écran plat, une chambre avec lit queen size et une chambre avec lits jumeaux. Il dispose d''une salle de bain avec baignoire, d''une cuisine ouverte entièrement équipée (réfrigérateur, four, machine à café, bouilloire, grille-pain, plaque électrique, vaisselle et couverts) et d''une terrasse privée. Capacité maximale : 4 personnes.',
  description_en = 'Located on the ground floor, this bright and spacious two-bedroom chalet features a separate living room with a comfortable sofa and flat-screen TV, one queen-size bedroom and one twin bedroom. It has a bathroom with bathtub, a fully equipped open kitchen (fridge, oven, coffee machine, kettle, toaster, electric cooktop, dishes and cutlery) and a private terrace. Maximum occupancy: 4 guests.',
  description_ar = 'يقع هذا الشاليه في الطابق الأرضي، ويتكون من غرفتي نوم وصالة معيشة منفصلة بأريكة مريحة وتلفاز بشاشة مسطحة، وغرفة بسرير كبير وأخرى بسريرين منفردين، وحمام بحوض استحمام ومطبخ مفتوح مجهز بالكامل وتراس خاص. الطاقة القصوى: 4 أشخاص.',
  amenities = '["air_conditioning","bathtub","coffee_machine","kitchen","terrace","wifi","tv","safe","parking","housekeeping"]'::jsonb,
  base_rate_minor = 68000,
  sort_order = 1
WHERE id = '10000000-0000-4000-8000-000000000101';

UPDATE unit_types SET
  code = 'APT',
  slug = 'apartment',
  name_fr = 'Appartement',
  name_en = 'Apartment',
  name_ar = 'شقة',
  short_desc_fr = 'Appart-hôtel de 75 m², deux chambres, cuisine équipée et grand balcon.',
  short_desc_en = '75 m² apart-hotel with two bedrooms, equipped kitchen and a large balcony.',
  short_desc_ar = 'شقة فندقية بمساحة 75 م²، غرفتا نوم ومطبخ مجهز وشرفة كبيرة.',
  description_fr = 'L''appartement est idéal pour les familles et les longs séjours : deux chambres, un séjour avec canapé et télévision, une salle de bain avec baignoire, une cuisine entièrement équipée et un grand balcon. Le ménage est assuré trois fois par semaine ; le linge de maison et le parking sont inclus. Capacité maximale : 4 personnes.',
  description_en = 'The apartment is ideal for families and longer stays: two bedrooms, a living area with sofa and TV, a bathroom with bathtub, a fully equipped kitchen and a large balcony. Housekeeping is provided three times a week; linen and parking are included. Maximum occupancy: 4 guests.',
  description_ar = 'تعد الشقة مثالية للعائلات والإقامات الطويلة: غرفتا نوم، صالة معيشة بأريكة وتلفاز، حمام بحوض استحمام، مطبخ مجهز بالكامل وشرفة كبيرة. يتم التنظيف ثلاث مرات أسبوعيًا، وتشمل الخدمة البياضات وموقف السيارات. الطاقة القصوى: 4 أشخاص.',
  amenities = '["air_conditioning","bathtub","coffee_machine","kitchen","terrace","wifi","tv","safe","parking","housekeeping"]'::jsonb,
  base_rate_minor = 56000,
  sort_order = 2
WHERE id = '10000000-0000-4000-8000-000000000104';

-- Recompute the seasonal calendar of the two kept categories from the new base price,
-- with the same rule bootstrap uses (rate plan modifier, then the season and weekend factor).
UPDATE rate_calendar rc SET price_minor = (
  round(
    greatest(0, round(ut.base_rate_minor * (1 + rp.modifier_percent / 100.0)) + rp.adjustment_minor)
    * (CASE
         WHEN extract(month FROM rc.stay_date) BETWEEN 6 AND 8 THEN 1.25
         WHEN extract(month FROM rc.stay_date) = 12 AND extract(day FROM rc.stay_date) >= 20 THEN 1.35
         WHEN extract(month FROM rc.stay_date) IN (12, 1) THEN 1.12
         WHEN extract(month FROM rc.stay_date) IN (4, 5, 9) THEN 1.1
         ELSE 1
       END)
    * (CASE WHEN extract(dow FROM rc.stay_date) IN (5, 6) THEN 1.08 ELSE 1 END)
    / 100
  ) * 100
)::int
FROM unit_types ut, rate_plans rp
WHERE rc.unit_type_id = ut.id
  AND rc.rate_plan_id = rp.id
  AND ut.id IN ('10000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000104')
  AND ut.code IN ('BUNG', 'APT');

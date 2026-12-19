import { CATEGORY_MAP, CONDITION_LABELS } from '@/lib/categories';
import type { CategorySlug, ListingCondition } from '@/lib/types';

export interface AiAssistInput {
  notes: string;
  photoNames: string[];
  category?: CategorySlug | '';
  condition?: ListingCondition | '';
  state?: string;
  city?: string;
  attributes?: Record<string, string>;
}

export interface AiAssistSuggestion {
  suggestedTitle: string;
  suggestedCategory: CategorySlug;
  suggestedDescription: string;
  groundedNotice: string;
  source: 'openai' | 'deterministic';
}

function inferCategoryFromText(text: string): CategorySlug {
  const lower = text.toLowerCase();
  if (/(iphone|samsung|tecno|infinix|redmi|pixel|ipad|tablet|phone)/.test(lower)) return 'phones';
  if (/(tyre|headlight|bumper|alternator|car part|spare part|brake pad)/.test(lower))
    return 'vehicle_parts';
  if (/(toyota|honda|lexus|mercedes|corolla|camry|accord|suv|car|bus|mileage)/.test(lower))
    return 'vehicles';
  if (/(flat|duplex|bedroom|apartment|self-contain|land|shop|office|rent|shortlet)/.test(lower))
    return 'property';
  if (/(macbook|laptop|tv|television|inverter|solar|ecoflow|speaker|ps5|camera)/.test(lower))
    return 'electronics';
  if (/(sofa|chair|bed|wardrobe|table|mattress|dining|furniture)/.test(lower)) return 'furniture';
  if (/(skincare|perfume|wig|serum|lotion|clipper|beauty)/.test(lower)) return 'health_beauty';
  if (/(stroller|crib|baby|pampers|toddler|diaper)/.test(lower)) return 'babies_kids';
  if (/(poultry|livestock|tractor|fertilizer|rice bag|cassava|catfish|farm)/.test(lower))
    return 'agriculture';
  if (/(bakery|oven|pos terminal|salon|industrial|generator|commercial)/.test(lower))
    return 'commercial_equipment';
  if (/(vacancy|hiring|cv|resume|job|sales rep|developer wanted)/.test(lower)) return 'jobs';
  if (/(nike|adidas|shoe|sneaker|bag|dress|watch|shirt|fashion)/.test(lower)) return 'fashion';
  if (/(repair|service|plumbing|install|technician|cleaning|delivery|design)/.test(lower))
    return 'services';
  return 'other';
}

function buildDeterministicSuggestion(input: AiAssistInput): AiAssistSuggestion {
  const combinedText = `${input.notes} ${input.photoNames.join(' ')}`.trim();
  const category: CategorySlug = input.category || inferCategoryFromText(combinedText);
  const categoryDef = CATEGORY_MAP[category];

  // Build title strictly from seller-supplied attributes or first sentence of seller notes
  const attrBits: string[] = [];
  if (input.attributes) {
    for (const field of categoryDef.fields) {
      const val = input.attributes[field.key]?.trim();
      if (val) {
        attrBits.push(field.unit ? `${val}${field.unit}` : val);
      }
    }
  }

  const cleanNotes = input.notes.trim();
  const firstLine = cleanNotes.split(/[\n.!?]/)[0]?.trim() ?? '';
  const baseTitle =
    attrBits.length > 0
      ? attrBits.slice(0, 3).join(' ')
      : firstLine.slice(0, 72) || `${categoryDef.shortLabel} listing`;

  const locationSuffix = input.city ? ` in ${input.city}` : '';
  const suggestedTitle = `${baseTitle}${locationSuffix}`.slice(0, 90);

  const lines: string[] = [];
  if (cleanNotes) {
    lines.push(cleanNotes);
  } else {
    lines.push(`Available ${categoryDef.shortLabel.toLowerCase()} listed on Marketly.`);
  }

  const providedSpecs = categoryDef.fields
    .map((f) => {
      const v = input.attributes?.[f.key]?.trim();
      return v ? `- ${f.label}: ${v}${f.unit ? ` ${f.unit}` : ''}` : null;
    })
    .filter(Boolean);

  if (providedSpecs.length > 0) {
    lines.push('\nDetails provided by seller:\n' + providedSpecs.join('\n'));
  }

  if (input.condition && input.condition !== 'not_applicable') {
    lines.push(`\nCondition stated by seller: ${CONDITION_LABELS[input.condition]}.`);
  }

  if (input.city || input.state) {
    lines.push(
      `\nInspection & collection around ${[input.city, input.state].filter(Boolean).join(', ')}.`
    );
  }

  return {
    suggestedTitle,
    suggestedCategory: category,
    suggestedDescription: lines.join('\n').trim(),
    groundedNotice:
      'Drafted strictly from the details you entered. Review and confirm all facts before publishing.',
    source: 'deterministic',
  };
}

export async function generateGroundedListingAssist(
  input: AiAssistInput
): Promise<AiAssistSuggestion> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return buildDeterministicSuggestion(input);
  }

  try {
    const prompt = [
      'You assist a Nigerian classifieds seller drafting a listing on Marketly.',
      'STRICT RULES:',
      '- Use ONLY facts explicitly present in the seller notes, photo filenames, location, and attributes.',
      '- NEVER invent specifications (e.g. battery health, mileage, warranty, defects, or condition claims) that the seller did not state.',
      '- Return valid JSON with keys: suggestedTitle (max 85 chars), suggestedCategory (one of: phones, electronics, vehicles, property, furniture, fashion, services, other), suggestedDescription (clear, concise, honest).',
      JSON.stringify(input),
    ].join('\n');

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      }),
    });

    if (!res.ok) return buildDeterministicSuggestion(input);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content;
    if (!raw) return buildDeterministicSuggestion(input);
    const parsed = JSON.parse(raw) as Partial<AiAssistSuggestion>;
    if (!parsed.suggestedTitle || !parsed.suggestedCategory || !parsed.suggestedDescription) {
      return buildDeterministicSuggestion(input);
    }
    return {
      suggestedTitle: parsed.suggestedTitle,
      suggestedCategory: parsed.suggestedCategory,
      suggestedDescription: parsed.suggestedDescription,
      groundedNotice:
        'Generated from your provided notes only. Please review and confirm before publishing.',
      source: 'openai',
    };
  } catch {
    return buildDeterministicSuggestion(input);
  }
}

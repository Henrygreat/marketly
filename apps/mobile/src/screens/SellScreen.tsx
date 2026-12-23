import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { ListingPhotoView } from '@/components/ListingPhotoView';
import { useAuth } from '@/context/AuthContext';
import { CONDITION_LABELS } from '@/lib/format';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS, RADII } from '@/theme/tokens';
import type { ListingCondition, ListingPhoto } from '@/types/marketly';
import { AuthScreen } from './AuthScreen';

const CONDITIONS: ListingCondition[] = [
  'brand_new',
  'foreign_used',
  'nigerian_used',
  'refurbished',
  'not_applicable',
];

export function SellScreen() {
  const navigation = useNavigation<any>();
  const { user, bootstrap, bumpDataRevision } = useAuth();

  const categories = useMemo(() => bootstrap?.categories ?? [], [bootstrap]);
  const locations = useMemo(() => bootstrap?.locations ?? [], [bootstrap]);

  const [categorySlug, setCategorySlug] = useState('phones');
  const [condition, setCondition] = useState<ListingCondition>('foreign_used');
  const [title, setTitle] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [isNegotiable, setIsNegotiable] = useState(true);
  const [stateName, setStateName] = useState(user?.state || 'Lagos');
  const [city, setCity] = useState(user?.city || 'Ikeja');
  const [area, setArea] = useState(user?.area || '');
  const [description, setDescription] = useState('');
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<ListingPhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.slug === categorySlug),
    [categories, categorySlug]
  );

  const stateCities = useMemo(() => {
    const loc = locations.find((l) => l.state === stateName);
    return loc?.cities ?? ['Ikeja', 'Lekki', 'Yaba', 'Surulere'];
  }, [locations, stateName]);

  if (!user) {
    return <AuthScreen />;
  }

  async function pickAndUpload(useCamera: boolean) {
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission needed', 'Allow camera access to snap an item photo.');
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission needed', 'Allow photo library access to attach photos.');
          return;
        }
      }

      const result = useCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.8,
            allowsMultipleSelection: false,
          });

      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setUploading(true);
      const uploaded = await marketlyApi.uploadListingPhoto({
        uri: asset.uri,
        name: asset.fileName || `android-${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      });
      setPhotos((prev) => [...prev, { ...uploaded, order: prev.length }]);
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setUploading(false);
    }
  }

  function removePhoto(id: string) {
    setPhotos((prev) =>
      prev.filter((p) => p.id !== id).map((p, idx) => ({ ...p, order: idx }))
    );
  }

  async function handleSubmit(status: 'active' | 'draft') {
    const priceNgn = Number(priceInput.replace(/,/g, '').trim());
    if (title.trim().length < 4) {
      Alert.alert('Title too short', 'Enter at least 4 characters for your listing title.');
      return;
    }
    if (!Number.isFinite(priceNgn) || priceNgn <= 0) {
      Alert.alert('Invalid price', 'Enter a valid price in Nigerian Naira (₦).');
      return;
    }
    if (description.trim().length < 10) {
      Alert.alert('Description too short', 'Write at least 10 characters describing the item.');
      return;
    }
    if (area.trim().length < 2) {
      Alert.alert('Area required', 'Enter your approximate neighbourhood (e.g. Ikeja GRA).');
      return;
    }
    if (status === 'active' && photos.length === 0) {
      Alert.alert('Photo recommended', 'Add at least 1 photo before publishing.');
      return;
    }

    setSubmitting(true);
    try {
      const cleanedAttrs: Record<string, string | number> = {};
      for (const field of selectedCategory?.fields ?? []) {
        const val = attributes[field.key]?.trim();
        if (field.required && !val) {
          Alert.alert('Missing field', `Please fill in "${field.label}".`);
          setSubmitting(false);
          return;
        }
        if (val) {
          cleanedAttrs[field.key] = field.type === 'number' ? Number(val) || val : val;
        }
      }

      const created = await marketlyApi.createListing({
        title: title.trim(),
        description: description.trim(),
        category: categorySlug,
        condition,
        priceNgn,
        isNegotiable,
        state: stateName,
        city,
        area: area.trim(),
        attributes: cleanedAttrs,
        photos,
        status,
      });
      bumpDataRevision();
      setTitle('');
      setPriceInput('');
      setDescription('');
      setAttributes({});
      setPhotos([]);

      Alert.alert(
        status === 'draft' ? 'Draft Saved' : 'Listing Published',
        `"${created.title}" is now ${created.status}.`,
        [
          {
            text: 'View Listing',
            onPress: () => navigation.navigate('ListingDetail', { listingId: created.id }),
          },
          { text: 'OK' },
        ]
      );
    } catch (err) {
      Alert.alert('Could not save listing', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Photos ({photos.length})</Text>
        <Text style={styles.hint}>Clear daylight photos help buyers inspect condition and build trust.</Text>
        <View style={styles.photoBtnRow}>
          <Pressable
            onPress={() => pickAndUpload(true)}
            disabled={uploading}
            style={styles.photoActionBtn}
          >
            <Ionicons name="camera-outline" size={18} color={COLORS.brand} />
            <Text style={styles.photoActionText}>Take Photo</Text>
          </Pressable>
          <Pressable
            onPress={() => pickAndUpload(false)}
            disabled={uploading}
            style={styles.photoActionBtn}
          >
            <Ionicons name="images-outline" size={18} color={COLORS.brand} />
            <Text style={styles.photoActionText}>Choose Gallery</Text>
          </Pressable>
        </View>
        {uploading && (
          <View style={styles.uploadingRow}>
            <ActivityIndicator size="small" color={COLORS.brand} />
            <Text style={styles.hint}>Uploading image to Marketly...</Text>
          </View>
        )}
        {photos.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.previewRow}>
            {photos.map((p) => (
              <View key={p.id} style={styles.previewItem}>
                <ListingPhotoView url={p.url} style={styles.previewImg} />
                <Pressable onPress={() => removePhoto(p.id)} style={styles.removeBadge}>
                  <Ionicons name="close" size={14} color="#FFFFFF" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Category &amp; Condition</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
          {categories.map((cat) => (
            <Pressable
              key={cat.slug}
              onPress={() => {
                setCategorySlug(cat.slug);
                setAttributes({});
              }}
              style={[styles.chip, categorySlug === cat.slug && styles.chipActive]}
            >
              <Text style={[styles.chipText, categorySlug === cat.slug && styles.chipTextActive]}>
                {cat.shortLabel}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={styles.label}>Condition</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
          {CONDITIONS.map((c) => (
            <Pressable
              key={c}
              onPress={() => setCondition(c)}
              style={[styles.chip, condition === c && styles.chipActive]}
            >
              <Text style={[styles.chipText, condition === c && styles.chipTextActive]}>
                {CONDITION_LABELS[c]}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {(selectedCategory?.fields ?? []).map((field) => (
          <View key={field.key} style={{ marginTop: 8 }}>
            <Text style={styles.label}>
              {field.label}
              {field.required ? ' *' : ''}
            </Text>
            {field.type === 'select' && field.options?.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {field.options.map((opt) => (
                  <Pressable
                    key={opt}
                    onPress={() => setAttributes((prev) => ({ ...prev, [field.key]: opt }))}
                    style={[
                      styles.subChip,
                      attributes[field.key] === opt && styles.subChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.subChipText,
                        attributes[field.key] === opt && styles.subChipTextActive,
                      ]}
                    >
                      {opt}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : (
              <TextInput
                value={attributes[field.key] ?? ''}
                onChangeText={(v) => setAttributes((prev) => ({ ...prev, [field.key]: v }))}
                placeholder={field.placeholder || `Enter ${field.label}`}
                keyboardType={field.type === 'number' ? 'numeric' : 'default'}
                style={styles.input}
              />
            )}
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Price &amp; Details</Text>
        <Text style={styles.label}>Title *</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. iPhone 14 Pro 256GB Clean UK Used"
          style={styles.input}
        />

        <Text style={styles.label}>Price (₦) *</Text>
        <TextInput
          value={priceInput}
          onChangeText={setPriceInput}
          placeholder="e.g. 850000"
          keyboardType="numeric"
          style={styles.input}
        />

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Open to price negotiation</Text>
          <Switch value={isNegotiable} onValueChange={setIsNegotiable} trackColor={{ true: COLORS.brand }} />
        </View>

        <Text style={styles.label}>Description *</Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Honest condition, battery health, faults if any, and collection details..."
          multiline
          numberOfLines={4}
          style={[styles.input, styles.textArea]}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Approximate Collection Location</Text>
        <Text style={styles.label}>State</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
          {locations.map((loc) => (
            <Pressable
              key={loc.state}
              onPress={() => {
                setStateName(loc.state);
                if (loc.cities?.[0]) setCity(loc.cities[0]);
              }}
              style={[styles.chip, stateName === loc.state && styles.chipActive]}
            >
              <Text style={[styles.chipText, stateName === loc.state && styles.chipTextActive]}>
                {loc.state}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={styles.label}>City</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
          {stateCities.map((c) => (
            <Pressable
              key={c}
              onPress={() => setCity(c)}
              style={[styles.subChip, city === c && styles.subChipActive]}
            >
              <Text style={[styles.subChipText, city === c && styles.subChipTextActive]}>{c}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={styles.label}>Area / Neighbourhood *</Text>
        <TextInput
          value={area}
          onChangeText={setArea}
          placeholder="e.g. Otigba, Computer Village"
          style={styles.input}
        />

        <View style={styles.submitRow}>
          <Pressable
            onPress={() => handleSubmit('draft')}
            disabled={submitting || uploading}
            style={styles.draftBtn}
          >
            <Text style={styles.draftText}>Save Draft</Text>
          </Pressable>
          <Pressable
            onPress={() => handleSubmit('active')}
            disabled={submitting || uploading}
            style={styles.publishBtn}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.publishText}>Publish Listing</Text>
            )}
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, paddingBottom: 34, gap: 12 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 8,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  hint: { fontSize: 12, color: COLORS.inkMuted },
  photoBtnRow: { flexDirection: 'row', gap: 10 },
  photoActionBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.brandLight,
    borderRadius: RADII.md,
    paddingVertical: 11,
  },
  photoActionText: { fontSize: 13, fontWeight: '700', color: COLORS.brandDark },
  uploadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  previewRow: { marginTop: 4 },
  previewItem: { position: 'relative', marginRight: 10 },
  previewImg: { width: 88, height: 88, borderRadius: RADII.md },
  removeBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.inkMuted, marginTop: 4 },
  chipScroll: { flexGrow: 0 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    backgroundColor: COLORS.bg,
  },
  chipActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.inkMuted },
  chipTextActive: { color: '#FFFFFF' },
  subChip: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
    marginRight: 6,
  },
  subChipActive: { backgroundColor: COLORS.ink },
  subChipText: { fontSize: 12, fontWeight: '600', color: COLORS.inkMuted },
  subChipTextActive: { color: '#FFFFFF' },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
    backgroundColor: '#FFFFFF',
  },
  textArea: { minHeight: 92, textAlignVertical: 'top' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  switchLabel: { fontSize: 13, fontWeight: '700', color: COLORS.ink },
  submitRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  draftBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  draftText: { fontSize: 14, fontWeight: '700', color: COLORS.ink },
  publishBtn: {
    flex: 2,
    backgroundColor: COLORS.brand,
    borderRadius: RADII.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  publishText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});

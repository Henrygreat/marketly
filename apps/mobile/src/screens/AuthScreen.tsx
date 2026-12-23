import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { COLORS, RADII } from '@/theme/tokens';

export function AuthScreen({ onDone }: { onDone?: () => void }) {
  const { signIn, signUp, bootstrap } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [stateName, setStateName] = useState('Lagos');
  const [city, setCity] = useState('Ikeja');
  const [area, setArea] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const locations = bootstrap?.locations ?? [];
  const selectedState = locations.find((l) => l.state === stateName);
  const cities = selectedState?.cities ?? ['Ikeja', 'Lekki', 'Yaba'];

  async function handleSubmit() {
    if (submitting) return;
    setSubmitting(true);
    try {
      if (mode === 'login') {
        if (!email.trim() || !password) {
          Alert.alert('Missing details', 'Enter your email or +234 phone and password.');
          return;
        }
        await signIn(email.trim(), password);
      } else {
        if (!fullName.trim() || !email.trim() || password.length < 6) {
          Alert.alert('Check fields', 'Name, valid email, and a 6+ character password are required.');
          return;
        }
        await signUp({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          password,
          state: stateName,
          city,
          area: area.trim() || undefined,
        });
      }
      onDone?.();
    } catch (err) {
      Alert.alert(
        mode === 'login' ? 'Sign in failed' : 'Registration failed',
        err instanceof Error ? err.message : 'Unable to authenticate with Marketly.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.brandTag}>MARKETLY NIGERIA</Text>
          <Text style={styles.heading}>
            {mode === 'login' ? 'Sign in to Marketly' : 'Create a Marketly account'}
          </Text>
          <Text style={styles.subheading}>
            Your session stays synced with the Marketly website and PostgreSQL database.
          </Text>

          <View style={styles.tabRow}>
            <Pressable
              onPress={() => setMode('login')}
              style={[styles.tab, mode === 'login' && styles.tabActive]}
            >
              <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Sign In</Text>
            </Pressable>
            <Pressable
              onPress={() => setMode('register')}
              style={[styles.tab, mode === 'register' && styles.tabActive]}
            >
              <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>
                Create Account
              </Text>
            </Pressable>
          </View>

          {mode === 'register' && (
            <>
              <Text style={styles.label}>Full Name</Text>
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="e.g. Chinedu Okafor"
                style={styles.input}
                autoCapitalize="words"
              />
              <Text style={styles.label}>Nigerian Phone (+234 optional)</Text>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="+2348031234567"
                style={styles.input}
                keyboardType="phone-pad"
              />
            </>
          )}

          <Text style={styles.label}>
            {mode === 'login' ? 'Email or +234 Phone Number' : 'Email Address'}
          </Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.ng"
            style={styles.input}
            autoCapitalize="none"
            keyboardType="email-address"
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Enter password"
            style={styles.input}
            secureTextEntry
          />

          {mode === 'register' && (
            <>
              <Text style={styles.label}>State</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {(locations.length > 0
                  ? locations.slice(0, 12).map((l) => l.state)
                  : ['Lagos', 'Abuja (FCT)', 'Rivers', 'Oyo', 'Kano']
                ).map((st) => (
                  <Pressable
                    key={st}
                    onPress={() => {
                      setStateName(st);
                      const found = locations.find((l) => l.state === st);
                      if (found?.cities?.[0]) setCity(found.cities[0]);
                    }}
                    style={[styles.chip, stateName === st && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, stateName === st && styles.chipTextActive]}>{st}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text style={styles.label}>City</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {cities.map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setCity(c)}
                    style={[styles.chip, city === c && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, city === c && styles.chipTextActive]}>{c}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text style={styles.label}>Area / Neighbourhood (optional)</Text>
              <TextInput
                value={area}
                onChangeText={setArea}
                placeholder="e.g. Computer Village"
                style={styles.input}
              />
            </>
          )}

          <Pressable
            onPress={handleSubmit}
            disabled={submitting}
            style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed, submitting && styles.disabled]}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitText}>
                {mode === 'login' ? 'Sign In' : 'Create Account'}
              </Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 16, paddingBottom: 40 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  brandTag: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.brand,
    letterSpacing: 1,
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.ink,
    marginTop: 4,
  },
  subheading: {
    fontSize: 13,
    color: COLORS.inkMuted,
    marginTop: 4,
    marginBottom: 14,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.md,
    padding: 4,
    marginBottom: 12,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: RADII.sm,
  },
  tabActive: {
    backgroundColor: COLORS.card,
  },
  tabText: { fontSize: 13, fontWeight: '600', color: COLORS.inkMuted },
  tabTextActive: { color: COLORS.ink, fontWeight: '700' },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkMuted,
    marginTop: 10,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
  },
  chipScroll: { marginBottom: 4 },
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
  chipText: { fontSize: 12, fontWeight: '600', color: COLORS.inkMuted },
  chipTextActive: { color: '#FFFFFF' },
  submitBtn: {
    marginTop: 18,
    backgroundColor: COLORS.brand,
    borderRadius: RADII.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  submitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.9 },
  disabled: { opacity: 0.6 },
});

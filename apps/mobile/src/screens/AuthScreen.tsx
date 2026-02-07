import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { backendAuth, backendData, isLocal } from '../lib/backend';

type Mode = 'phone' | 'email';

const authModeEnv = (process.env.EXPO_PUBLIC_AUTH_MODE || 'phone').toLowerCase();
const modeValue = authModeEnv === 'phone' || authModeEnv === 'email' || authModeEnv === 'both'
  ? authModeEnv
  : 'phone';
const allowPhone = !isLocal && (modeValue === 'phone' || modeValue === 'both');
const allowEmail = modeValue === 'email' || modeValue === 'both' || isLocal;
const phoneOnly = modeValue === 'phone' && !isLocal;

export function AuthScreen() {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<Mode>(allowPhone ? 'phone' : 'email');

  const normalizePhone = (value: string) => {
    const cleaned = value.replace(/[^\d+]/g, '').trim();
    const parsed = parsePhoneNumberFromString(cleaned, 'FR');
    if (parsed) return parsed.number;
    if (/^0\d{9}$/.test(cleaned)) return `+33${cleaned.slice(1)}`;
    if (/^33\d{9}$/.test(cleaned)) return `+${cleaned}`;
    return value;
  };

  const sendOtp = async () => {
    setLoading(true);
    setLoading(false);
    try {
      const normalized = normalizePhone(phone);
      await backendAuth.signInWithOtp(normalized);
      setSent(true);
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const ensureProfile = async (user: any) => {
    await backendData.ensureProfile(user);
  };

  const verifyOtp = async () => {
    setLoading(true);
    setLoading(false);
    try {
      const normalized = normalizePhone(phone);
      const user = await backendAuth.verifyOtp(normalized, otp);
      if (user) await ensureProfile(user);
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const signInEmail = async () => {
    if (!email.trim() || !password) {
      Alert.alert('Erreur', 'Email et mot de passe requis');
      return;
    }
    setLoading(true);
    setLoading(false);
    try {
      const data = await backendAuth.signInWithPassword(email, password);
      if (data.user) await ensureProfile(data.user);
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const signUpEmail = async () => {
    if (!email.trim() || !password) {
      Alert.alert('Erreur', 'Email et mot de passe requis');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Erreur', 'Mot de passe trop court (min 6)');
      return;
    }
    setLoading(true);
    setLoading(false);
    try {
      const data = await backendAuth.signUp(email, password);
      if (data.user) await ensureProfile(data.user);
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Foke</Text>
      <Text style={styles.subtitle}>Connexion</Text>

      {allowPhone && allowEmail && !isLocal && !phoneOnly && (
        <View style={styles.modeRow}>
          <TouchableOpacity
            style={[styles.modeButton, mode === 'phone' && styles.modeButtonActive]}
            onPress={() => setMode('phone')}
          >
            <Text style={[styles.modeButtonText, mode === 'phone' && styles.modeButtonTextActive]}>
              Telephone
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeButton, mode === 'email' && styles.modeButtonActive]}
            onPress={() => setMode('email')}
          >
            <Text style={[styles.modeButtonText, mode === 'email' && styles.modeButtonTextActive]}>
              Email
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {allowPhone && (phoneOnly || mode === 'phone') && (
        <>
          <TextInput
            style={styles.input}
            placeholder="0612345678"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoCapitalize="none"
          />

          {sent && (
            <TextInput
              style={styles.input}
              placeholder="Code OTP"
              value={otp}
              onChangeText={setOtp}
              keyboardType="number-pad"
            />
          )}

          {!sent ? (
            <TouchableOpacity style={styles.button} onPress={sendOtp} disabled={loading}>
              <Text style={styles.buttonText}>Envoyer le code</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.button} onPress={verifyOtp} disabled={loading}>
              <Text style={styles.buttonText}>Verifier</Text>
            </TouchableOpacity>
          )}
        </>
      )}

      {!phoneOnly && mode === 'email' && allowEmail && (
        <>
          <TextInput
            style={styles.input}
            placeholder="email@domaine.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            placeholder="Mot de passe"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
          <TouchableOpacity style={styles.button} onPress={signInEmail} disabled={loading}>
            <Text style={styles.buttonText}>Connexion</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.buttonOutline} onPress={signUpEmail} disabled={loading}>
            <Text style={styles.buttonOutlineText}>Creer un compte</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8F3E8',
    padding: 24,
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    marginBottom: 24,
  },
  input: {
    width: '100%',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#ddd',
  },
  button: {
    backgroundColor: '#151515',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    width: '100%',
  },
  buttonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '600',
  },
  buttonOutline: {
    borderWidth: 1,
    borderColor: '#111',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    width: '100%',
    marginTop: 8,
  },
  buttonOutlineText: {
    textAlign: 'center',
    fontWeight: '600',
  },
  modeRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  modeButton: {
    flex: 1,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#111',
  },
  modeButtonActive: {
    backgroundColor: '#111',
  },
  modeButtonText: {
    textAlign: 'center',
    color: '#111',
    fontWeight: '600',
  },
  modeButtonTextActive: {
    color: '#fff',
  },
});

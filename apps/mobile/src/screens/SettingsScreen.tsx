import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, Linking, Platform } from 'react-native';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import * as Notifications from 'expo-notifications';
import { backendAuth, backendData, isLocal } from '../lib/backend';
import { registerForPushNotificationsAsync } from '../lib/push';

export function SettingsScreen() {
  const [displayName, setDisplayName] = useState('');
  const [contact, setContact] = useState('');
  const [notifStatus, setNotifStatus] = useState<Notifications.PermissionStatus | 'unknown'>('unknown');
  const formatNational = (value: string) => {
    const cleaned = value.replace(/[^\d+]/g, '').trim();
    const parsed = parsePhoneNumberFromString(cleaned, 'FR');
    if (parsed) return parsed.formatNational();
    if (/^\+33\d{9}$/.test(cleaned)) return `0${cleaned.slice(3)}`;
    return value;
  };

  useEffect(() => {
    const load = async () => {
      const user = await backendAuth.getUser();
      if (!user) return;
      const raw = user.phone ?? user.email ?? '';
      setContact(formatNational(raw));
      const profile = await backendData.getProfile(user.id);
      setDisplayName(profile?.display_name ?? '');
    };
    load();
  }, []);

  useEffect(() => {
    const loadPermissions = async () => {
      const perms = await Notifications.getPermissionsAsync();
      setNotifStatus(perms.status);
    };
    loadPermissions();
  }, []);

  const save = async () => {
    const user = await backendAuth.getUser();
    if (!user) return;
    try {
      await backendData.updateProfile(user.id, { display_name: displayName });
      Alert.alert('OK', 'Profil mis a jour');
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const signOut = async () => {
    await backendAuth.signOut();
  };

  const enableNotifications = async () => {
    const { status } = await Notifications.requestPermissionsAsync();
    setNotifStatus(status);
    if (status !== 'granted') {
      Alert.alert('Notifications desactivees', 'Active-les dans les Reglages iOS.');
      return;
    }
    if (isLocal) return;
    const user = await backendAuth.getUser();
    if (!user) return;
    const token = await registerForPushNotificationsAsync();
    if (!token) return;
    const { supabase } = await import('../lib/supabase');
    await supabase.from('devices').upsert({
      uid: user.id,
      expo_push_token: token,
      platform: Platform.OS,
      updated_at: new Date().toISOString(),
    });
  };

  const openSettings = async () => {
    await Linking.openSettings();
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Parametres</Text>
      <Text style={styles.label}>Contact</Text>
      <Text style={styles.value}>{contact}</Text>
      <Text style={styles.label}>Pseudo</Text>
      <TextInput
        style={styles.input}
        value={displayName}
        onChangeText={setDisplayName}
        placeholder="Ton pseudo"
      />
      <TouchableOpacity style={styles.button} onPress={save}>
        <Text style={styles.buttonText}>Enregistrer</Text>
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Notifications</Text>
      <Text style={styles.value}>Statut: {notifStatus}</Text>
      <TouchableOpacity style={styles.button} onPress={enableNotifications}>
        <Text style={styles.buttonText}>Activer les notifications</Text>
      </TouchableOpacity>
      {notifStatus === 'denied' && (
        <TouchableOpacity style={styles.buttonGhost} onPress={openSettings}>
          <Text style={styles.buttonGhostText}>Ouvrir les reglages iOS</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity style={styles.buttonGhost} onPress={signOut}>
        <Text style={styles.buttonGhostText}>Se deconnecter</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F3E8',
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#555',
    marginTop: 12,
  },
  value: {
    fontSize: 16,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 24,
  },
  input: {
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    marginTop: 8,
  },
  button: {
    backgroundColor: '#111',
    padding: 12,
    borderRadius: 8,
    marginTop: 16,
  },
  buttonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '600',
  },
  buttonGhost: {
    marginTop: 16,
  },
  buttonGhostText: {
    textAlign: 'center',
    color: '#111',
    textDecorationLine: 'underline',
  },
});

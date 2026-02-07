import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { backendData } from '../lib/backend';
import { api } from '../lib/api';

export function IncomingFokeScreen({ route, navigation }: any) {
  const { fokeId } = route.params;
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    const load = async () => {
      const foke = await backendData.getFoke(fokeId);
      if (foke?.expires_at) {
        setExpiresAt(new Date(foke.expires_at));
      }
    };
    load();
  }, [fokeId]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!expiresAt) return;
      const ms = expiresAt.getTime() - Date.now();
      setRemaining(Math.max(Math.ceil(ms / 1000), 0));
    }, 200);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const accept = async () => {
    try {
      const result = await api.acceptFoke(fokeId);
      navigation.replace('Chat', { sessionId: result.sessionId });
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Foke recu</Text>
      <Text style={styles.timer}>{remaining}s</Text>
      <TouchableOpacity style={styles.button} onPress={accept} disabled={remaining <= 0}>
        <Text style={styles.buttonText}>Accepter</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.buttonGhost} onPress={() => navigation.goBack()}>
        <Text style={styles.buttonGhostText}>Ignorer</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F3E8',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
  },
  timer: {
    fontSize: 48,
    marginVertical: 16,
  },
  button: {
    backgroundColor: '#111',
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 8,
  },
  buttonText: {
    color: '#fff',
    fontWeight: '600',
  },
  buttonGhost: {
    marginTop: 16,
  },
  buttonGhostText: {
    textDecorationLine: 'underline',
  },
});

import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, FlatList } from 'react-native';
import * as Contacts from 'expo-contacts';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { api } from '../lib/api';

export function HomeScreen({ navigation }: any) {
  const [phone, setPhone] = useState('');
  const [contacts, setContacts] = useState<Contacts.Contact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

  const normalizePhone = (value: string) => {
    const cleaned = value.replace(/[^\d+]/g, '').trim();
    const parsed = parsePhoneNumberFromString(cleaned, 'FR');
    if (parsed) return parsed.number;
    if (/^0\d{9}$/.test(cleaned)) return `+33${cleaned.slice(1)}`;
    if (/^33\d{9}$/.test(cleaned)) return `+${cleaned}`;
    return value;
  };

  const formatNational = (value: string) => {
    const cleaned = value.replace(/[^\d+]/g, '').trim();
    const parsed = parsePhoneNumberFromString(cleaned, 'FR');
    if (parsed) return parsed.formatNational();
    if (/^\+33\d{9}$/.test(cleaned)) return `0${cleaned.slice(3)}`;
    return value;
  };

  const handleSend = async () => {
    try {
      const normalized = normalizePhone(phone);
      const result = await api.sendFoke(normalized);
      Alert.alert('Foke', `Statut: ${result.status}`);
      setPhone('');
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const loadContacts = async () => {
    setLoadingContacts(true);
    const { status } = await Contacts.requestPermissionsAsync();
    if (status !== 'granted') {
      setLoadingContacts(false);
      Alert.alert('Permission requise', "Autorise l'acces aux contacts pour selectionner un numero.");
      return;
    }

    const { data } = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers],
      pageSize: 50,
    });
    setContacts(data ?? []);
    setLoadingContacts(false);
  };

  const selectContact = (contact: Contacts.Contact) => {
    const number = contact.phoneNumbers?.[0]?.number;
    if (number) {
      setPhone(formatNational(number));
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Envoyer un foke</Text>
      <TextInput
        style={styles.input}
        placeholder="0612345678"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      <TouchableOpacity style={styles.button} onPress={handleSend}>
        <Text style={styles.buttonText}>Envoyer</Text>
      </TouchableOpacity>

      <View style={styles.section}>
        <TouchableOpacity style={styles.buttonOutline} onPress={loadContacts} disabled={loadingContacts}>
          <Text style={styles.buttonOutlineText}>Choisir dans contacts</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={contacts}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.contactItem} onPress={() => selectContact(item)}>
            <Text style={styles.contactName}>{item.name}</Text>
            <Text style={styles.contactNumber}>
              {item.phoneNumbers?.[0]?.number ? formatNational(item.phoneNumbers[0].number!) : ''}
            </Text>
          </TouchableOpacity>
        )}
      />

      <TouchableOpacity style={styles.buttonGhost} onPress={() => navigation.navigate('Settings')}>
        <Text style={styles.buttonGhostText}>Parametres</Text>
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
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    marginBottom: 12,
  },
  button: {
    backgroundColor: '#111',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  buttonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '600',
  },
  section: {
    marginTop: 16,
  },
  buttonOutline: {
    borderColor: '#111',
    borderWidth: 1,
    padding: 10,
    borderRadius: 8,
  },
  buttonOutlineText: {
    textAlign: 'center',
  },
  contactItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ddd',
  },
  contactName: {
    fontWeight: '600',
  },
  contactNumber: {
    color: '#666',
  },
  buttonGhost: {
    marginTop: 12,
  },
  buttonGhostText: {
    color: '#111',
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
});

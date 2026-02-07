import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, FlatList, Image, Alert } from 'react-native';
import { Audio } from 'expo-av';
import * as ImagePicker from 'expo-image-picker';
import { backendAuth, backendData, isLocal } from '../lib/backend';
import { api } from '../lib/api';

type Message = {
  id: string;
  session_id: string;
  sender_uid: string;
  type: 'text' | 'image' | 'audio';
  text?: string | null;
  media_path?: string | null;
  created_at: string;
};

export function ChatScreen({ route, navigation }: any) {
  const { sessionId } = route.params;
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [userId, setUserId] = useState('');
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [otherUserId, setOtherUserId] = useState('');
  const [contactStatus, setContactStatus] = useState('');
  const [sessionClosed, setSessionClosed] = useState(false);
  const recordingRef = useRef<Audio.Recording | null>(null);

  useEffect(() => {
    const load = async () => {
      const user = await backendAuth.getUser();
      if (user) setUserId(user.id);

      const session = await backendData.getSession(sessionId);
      if (session?.ended_at) {
        setSessionClosed(true);
        Alert.alert('Session fermee', 'Cette session est terminee.', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
        return;
      }
      if (session?.participants && user) {
        const other = (session.participants as string[]).find((id) => id !== user?.id);
        if (other) setOtherUserId(other);
      }

      const data = await backendData.listMessages(sessionId);
      setMessages((data as Message[]) ?? []);
    };
    load();
  }, [sessionId]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    if (isLocal) return;
    const setupSessionWatcher = async () => {
      const { supabase } = await import('../lib/supabase');
      const channel = supabase
        .channel(`session:${sessionId}`)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'sessions',
          filter: `id=eq.${sessionId}`,
        }, (payload) => {
          const row = payload.new as any;
          if (row?.ended_at && !sessionClosed) {
            setSessionClosed(true);
            Alert.alert('Session fermee', 'L’autre personne a ferme le chat.', [
              { text: 'OK', onPress: () => navigation.goBack() },
            ]);
          }
        })
        .subscribe();

      const poll = setInterval(async () => {
        try {
          const { data, error } = await supabase
            .from('sessions')
            .select('ended_at')
            .eq('id', sessionId)
            .maybeSingle();
          if (error) return;
          if (data?.ended_at && !sessionClosed) {
            setSessionClosed(true);
            Alert.alert('Session fermee', 'L’autre personne a ferme le chat.', [
              { text: 'OK', onPress: () => navigation.goBack() },
            ]);
          }
        } catch {
          // ignore
        }
      }, 4000);

      cleanup = () => {
        supabase.removeChannel(channel);
        clearInterval(poll);
      };
    };

    setupSessionWatcher();
    return () => {
      if (cleanup) cleanup();
    };
  }, [sessionId, sessionClosed]);

  useEffect(() => {
    const unsubscribe = backendData.subscribeMessages(sessionId, (msg) => {
      setMessages((prev) => [...prev, msg as Message]);
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [sessionId]);

  useEffect(() => {
    const missing = messages
      .map((m) => m.media_path)
      .filter((p): p is string => !!p)
      .filter((p) => !mediaUrls[p]);
    if (missing.length === 0) return;
    missing.forEach((path) => {
      getSignedUrl(path).catch(() => null);
    });
  }, [messages, mediaUrls]);

  const sendText = async () => {
    if (!text.trim() || sessionClosed) return;
    const content = text.trim();
    setText('');
    try {
      await backendData.insertMessage({
        session_id: sessionId,
        sender_uid: userId,
        type: 'text',
        text: content,
      });
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const pickImage = async () => {
    if (sessionClosed) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });
    if (result.canceled || !result.assets[0]?.uri) return;

    try {
      const path = await backendData.uploadMedia(sessionId, result.assets[0].uri, 'image/jpeg');
      await backendData.insertMessage({
        session_id: sessionId,
        sender_uid: userId,
        type: 'image',
        media_path: path,
      });
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const startRecording = async () => {
    if (sessionClosed) return;
    const { status } = await Audio.requestPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission requise', 'Autorise le micro pour envoyer un audio.');
      return;
    }
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
    recordingRef.current = recording;
    setIsRecording(true);
  };

  const stopRecording = async () => {
    if (sessionClosed) return;
    const recording = recordingRef.current;
    if (!recording) return;
    await recording.stopAndUnloadAsync();
    const uri = recording.getURI();
    recordingRef.current = null;
    setIsRecording(false);
    if (!uri) return;

    try {
      const path = await backendData.uploadMedia(sessionId, uri, 'audio/m4a');
      await backendData.insertMessage({
        session_id: sessionId,
        sender_uid: userId,
        type: 'audio',
        media_path: path,
      });
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const getSignedUrl = async (path: string) => {
    if (mediaUrls[path]) return mediaUrls[path];
    const { signedUrl } = await backendData.createSignedUrl(path);
    if (signedUrl) {
      setMediaUrls((prev) => ({ ...prev, [path]: signedUrl }));
      return signedUrl;
    }
    return '';
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isMine = item.sender_uid === userId;
    const textStyle = [styles.messageText, !isMine && styles.messageTextDark];
    return (
      <View style={[styles.message, isMine ? styles.mine : styles.theirs]}>
        {item.type === 'text' && <Text style={textStyle}>{item.text}</Text>}
        {item.type === 'image' && item.media_path && (
          <Image
            source={{ uri: mediaUrls[item.media_path] }}
            style={styles.image}
            onLoad={async () => {
              if (!mediaUrls[item.media_path]) {
                await getSignedUrl(item.media_path!);
              }
            }}
          />
        )}
        {item.type === 'audio' && item.media_path && (
          <TouchableOpacity
            onPress={async () => {
              const url = await getSignedUrl(item.media_path!);
              const { sound } = await Audio.Sound.createAsync({ uri: url });
              sound.setOnPlaybackStatusUpdate((status) => {
                if (status.isLoaded && status.didJustFinish) {
                  sound.unloadAsync();
                }
              });
              await sound.playAsync();
            }}
          >
            <Text style={[styles.audioButton, !isMine && styles.audioButtonDark]}>Ecouter</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const closeChat = async () => {
    try {
      await api.closeSession(sessionId);
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const keepContact = async () => {
    if (!otherUserId || !userId) return;
    try {
      const result = await backendData.keepContact(sessionId, userId, otherUserId);
      setContactStatus(result.created ? 'Contact cree' : "En attente de l'autre");
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const blockUser = async () => {
    if (!otherUserId) return;
    try {
      await backendData.blockUser(userId, otherUserId);
      Alert.alert('OK', 'Utilisateur bloque');
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  const reportUser = async () => {
    if (!otherUserId) return;
    try {
      await backendData.reportUser(userId, otherUserId, 'manual');
      Alert.alert('OK', 'Utilisateur signale');
    } catch (err: any) {
      Alert.alert('Erreur', err.message);
    }
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderMessage}
        contentContainerStyle={styles.list}
      />
      <View style={styles.inputRow}>
        <TouchableOpacity onPress={pickImage} style={styles.mediaButton}>
          <Text>Img</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={isRecording ? stopRecording : startRecording}
          style={styles.mediaButton}
        >
          <Text>{isRecording ? 'Stop' : 'Rec'}</Text>
        </TouchableOpacity>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={sessionClosed ? 'Session terminee' : 'Message...'}
          editable={!sessionClosed}
        />
        <TouchableOpacity onPress={sendText} style={styles.sendButton} disabled={sessionClosed}>
          <Text style={styles.sendText}>Envoyer</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity style={styles.closeButton} onPress={closeChat}>
        <Text style={styles.closeText}>Fermer la session</Text>
      </TouchableOpacity>
      <View style={styles.contactRow}>
        <TouchableOpacity style={styles.contactButton} onPress={keepContact} disabled={!otherUserId}>
          <Text style={styles.contactText}>Garder contact</Text>
        </TouchableOpacity>
        {contactStatus ? <Text style={styles.contactStatus}>{contactStatus}</Text> : null}
      </View>
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.actionButton} onPress={blockUser}>
          <Text style={styles.actionText}>Bloquer</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionButton} onPress={reportUser}>
          <Text style={styles.actionText}>Signaler</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F3E8',
  },
  list: {
    padding: 16,
  },
  message: {
    maxWidth: '80%',
    padding: 10,
    borderRadius: 10,
    marginBottom: 8,
  },
  mine: {
    alignSelf: 'flex-end',
    backgroundColor: '#111',
  },
  theirs: {
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
  },
  messageText: {
    color: '#fff',
  },
  messageTextDark: {
    color: '#111',
  },
  image: {
    width: 160,
    height: 160,
    borderRadius: 8,
  },
  audioButton: {
    color: '#fff',
    fontWeight: '600',
  },
  audioButtonDark: {
    color: '#111',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: '#ddd',
    backgroundColor: '#fff',
  },
  mediaButton: {
    paddingHorizontal: 8,
  },
  input: {
    flex: 1,
    paddingHorizontal: 10,
  },
  sendButton: {
    backgroundColor: '#111',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  sendText: {
    color: '#fff',
    fontWeight: '600',
  },
  closeButton: {
    alignItems: 'center',
    padding: 12,
  },
  closeText: {
    textDecorationLine: 'underline',
  },
  contactRow: {
    alignItems: 'center',
    paddingBottom: 8,
  },
  contactButton: {
    borderWidth: 1,
    borderColor: '#111',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  contactText: {
    fontWeight: '600',
  },
  contactStatus: {
    color: '#555',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: 12,
  },
  actionButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#111',
    borderRadius: 8,
  },
  actionText: {
    fontWeight: '600',
  },
});

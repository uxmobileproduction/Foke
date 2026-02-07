import 'react-native-gesture-handler';
import React, { useEffect, useRef, useState } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Notifications from 'expo-notifications';
import { Platform, Alert } from 'react-native';
import { backendAuth, backendData, isLocal } from './src/lib/backend';
import { api } from './src/lib/api';
import { registerForPushNotificationsAsync } from './src/lib/push';
import { AuthScreen } from './src/screens/AuthScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { IncomingFokeScreen } from './src/screens/IncomingFokeScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();

export default function App() {
  const [session, setSession] = useState<any>(null);
  const notificationListener = useRef<Notifications.Subscription | null>(null);
  const responseListener = useRef<Notifications.Subscription | null>(null);
  const seenFokesRef = useRef<Set<string>>(new Set());
  const seenSessionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    backendAuth.getSession().then((data) => setSession(data.user ? { user: data.user } : null));
    const authListener = backendAuth.onAuthStateChange((user) => {
      setSession(user ? { user } : null);
    });

    return () => {
      authListener.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    if (isLocal) return;
    backendData.ensureProfile(session.user).catch(() => {});
  }, [session]);

  useEffect(() => {
    const setupPush = async () => {
      if (!session?.user) return;
      if (isLocal) return;
      if (process.env.EXPO_PUBLIC_DISABLE_PUSH === 'true') return;
      const token = await registerForPushNotificationsAsync();
      if (!token) return;
      const { supabase } = await import('./src/lib/supabase');
      await supabase.from('devices').upsert({
        uid: session.user.id,
        expo_push_token: token,
        platform: Platform.OS,
        updated_at: new Date().toISOString(),
      });
    };

    setupPush();
  }, [session]);

  useEffect(() => {
    const setupFokeListener = async () => {
      if (!session?.user) return;
      if (isLocal) return;
      const { supabase } = await import('./src/lib/supabase');
      console.log('[realtime] setup fokes listener for', session.user.id);
      const channel = supabase
        .channel(`fokes:${session.user.id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'fokes',
          filter: `receiver_uid=eq.${session.user.id}`,
        }, (payload) => {
          const fokeId = (payload.new as any)?.id as string | undefined;
          if (!fokeId) return;
          if (seenFokesRef.current.has(fokeId)) return;
          seenFokesRef.current.add(fokeId);
          Alert.alert('Foke recu', 'Tu as 15s pour accepter.', [
            { text: 'Ignorer', style: 'cancel' },
            {
              text: 'Ouvrir',
              onPress: () => {
                if (navigationRef.isReady()) {
                  navigationRef.navigate('IncomingFoke', { fokeId });
                }
              },
            },
            {
              text: 'Accepter',
              onPress: async () => {
                try {
                  const result = await api.acceptFoke(fokeId);
                  if (navigationRef.isReady()) {
                    navigationRef.navigate('Chat', { sessionId: result.sessionId });
                  }
                } catch (err: any) {
                  Alert.alert('Erreur', err.message);
                }
              },
            },
          ]);
        })
        .subscribe((status) => {
          console.log('[realtime] fokes channel status', status);
        });

      const poll = setInterval(async () => {
        try {
          const { data, error } = await supabase
            .from('fokes')
            .select('id, expires_at, status')
            .eq('receiver_uid', session.user.id)
            .eq('status', 'pending')
            .order('created_at', { ascending: false })
            .limit(1);
          if (error) {
            console.log('[realtime] poll error', error.message);
            return;
          }
          const fokeId = data?.[0]?.id as string | undefined;
          if (!fokeId) return;
          if (seenFokesRef.current.has(fokeId)) return;
          seenFokesRef.current.add(fokeId);
          Alert.alert('Foke recu', 'Tu as 15s pour accepter.', [
            { text: 'Ignorer', style: 'cancel' },
            {
              text: 'Ouvrir',
              onPress: () => {
                if (navigationRef.isReady()) {
                  navigationRef.navigate('IncomingFoke', { fokeId });
                }
              },
            },
            {
              text: 'Accepter',
              onPress: async () => {
                try {
                  const result = await api.acceptFoke(fokeId);
                  if (navigationRef.isReady()) {
                    navigationRef.navigate('Chat', { sessionId: result.sessionId });
                  }
                } catch (err: any) {
                  Alert.alert('Erreur', err.message);
                }
              },
            },
          ]);
        } catch (err: any) {
          console.log('[realtime] poll exception', err?.message || err);
        }
      }, 4000);

      return () => {
        supabase.removeChannel(channel);
        clearInterval(poll);
      };
    };

    let cleanup: (() => void) | undefined;
    setupFokeListener().then((fn) => {
      cleanup = fn;
    });
    return () => {
      if (cleanup) cleanup();
    };
  }, [session]);

  useEffect(() => {
    const setupSessionListener = async () => {
      if (!session?.user) return;
      if (isLocal) return;
      const { supabase } = await import('./src/lib/supabase');
      console.log('[realtime] setup sessions listener for', session.user.id);
      const channel = supabase
        .channel(`sessions:${session.user.id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'sessions',
        }, (payload) => {
          const sessionRow = payload.new as any;
          const participants = sessionRow?.participants as string[] | undefined;
          const sessionId = sessionRow?.id as string | undefined;
          if (!sessionId || !participants?.includes(session.user.id)) return;
          if (seenSessionsRef.current.has(sessionId)) return;
          seenSessionsRef.current.add(sessionId);
          if (navigationRef.isReady()) {
            navigationRef.navigate('Chat', { sessionId });
          }
        })
        .subscribe((status) => {
          console.log('[realtime] sessions channel status', status);
        });

      const poll = setInterval(async () => {
        try {
          const { data, error } = await supabase
            .from('sessions')
            .select('id, participants')
            .contains('participants', [session.user.id])
            .order('created_at', { ascending: false })
            .limit(1);
          if (error) {
            console.log('[realtime] sessions poll error', error.message);
            return;
          }
          const sessionId = data?.[0]?.id as string | undefined;
          if (!sessionId) return;
          if (seenSessionsRef.current.has(sessionId)) return;
          seenSessionsRef.current.add(sessionId);
          if (navigationRef.isReady()) {
            navigationRef.navigate('Chat', { sessionId });
          }
        } catch (err: any) {
          console.log('[realtime] sessions poll exception', err?.message || err);
        }
      }, 4000);

      return () => {
        supabase.removeChannel(channel);
        clearInterval(poll);
      };
    };

    let cleanup: (() => void) | undefined;
    setupSessionListener().then((fn) => {
      cleanup = fn;
    });
    return () => {
      if (cleanup) cleanup();
    };
  }, [session]);

  useEffect(() => {
    notificationListener.current = Notifications.addNotificationReceivedListener((notification) => {
      const fokeId = notification.request.content.data?.fokeId as string | undefined;
      if (fokeId && navigationRef.isReady()) {
        navigationRef.navigate('IncomingFoke', { fokeId });
      }
      const sessionId = notification.request.content.data?.sessionId as string | undefined;
      if (sessionId && navigationRef.isReady()) {
        navigationRef.navigate('Chat', { sessionId });
      }
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as any;
      if (data?.fokeId && navigationRef.isReady()) {
        navigationRef.navigate('IncomingFoke', { fokeId: data.fokeId });
      }
      if (data?.sessionId && navigationRef.isReady()) {
        navigationRef.navigate('Chat', { sessionId: data.sessionId });
      }
    });

    return () => {
      notificationListener.current?.remove();
      responseListener.current?.remove();
    };
  }, []);

  return (
    <NavigationContainer ref={navigationRef}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {!session ? (
          <Stack.Screen name="Auth" component={AuthScreen} />
        ) : (
          <>
            <Stack.Screen name="Home" component={HomeScreen} />
            <Stack.Screen name="IncomingFoke" component={IncomingFokeScreen} />
            <Stack.Screen name="Chat" component={ChatScreen} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

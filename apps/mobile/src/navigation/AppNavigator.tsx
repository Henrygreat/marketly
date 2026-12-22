import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { AccountScreen } from '@/screens/AccountScreen';
import { BrowseScreen } from '@/screens/BrowseScreen';
import { ChatThreadScreen } from '@/screens/ChatThreadScreen';
import { InboxScreen } from '@/screens/InboxScreen';
import { ListingDetailScreen } from '@/screens/ListingDetailScreen';
import { SavedScreen } from '@/screens/SavedScreen';
import { SellScreen } from '@/screens/SellScreen';
import { COLORS } from '@/theme/tokens';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: COLORS.brand },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: '800' },
        tabBarActiveTintColor: COLORS.brand,
        tabBarInactiveTintColor: COLORS.inkSubtle,
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.border,
        },
        tabBarIcon: ({ color, size, focused }) => {
          const map: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
            Browse: ['compass', 'compass-outline'],
            Saved: ['heart', 'heart-outline'],
            Sell: ['add-circle', 'add-circle-outline'],
            Inbox: ['chatbubbles', 'chatbubbles-outline'],
            Account: ['person', 'person-outline'],
          };
          const [activeIcon, inactiveIcon] = map[route.name] || ['ellipse', 'ellipse-outline'];
          return <Ionicons name={focused ? activeIcon : inactiveIcon} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Browse" component={BrowseScreen} options={{ title: 'Marketly' }} />
      <Tab.Screen name="Saved" component={SavedScreen} options={{ title: 'Saved' }} />
      <Tab.Screen name="Sell" component={SellScreen} options={{ title: 'Post Item' }} />
      <Tab.Screen name="Inbox" component={InboxScreen} options={{ title: 'Inbox' }} />
      <Tab.Screen name="Account" component={AccountScreen} options={{ title: 'Account' }} />
    </Tab.Navigator>
  );
}

export function AppNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.brand },
          headerTintColor: '#FFFFFF',
          headerTitleStyle: { fontWeight: '800' },
        }}
      >
        <Stack.Screen name="MainTabs" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen
          name="ListingDetail"
          component={ListingDetailScreen}
          options={{ title: 'Listing Details' }}
        />
        <Stack.Screen
          name="ChatThread"
          component={ChatThreadScreen}
          options={({ route }: any) => ({ title: route.params?.title || 'Chat' })}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

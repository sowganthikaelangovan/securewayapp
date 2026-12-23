import { registerRootComponent } from "expo";
import React, { useEffect } from "react";
import { StatusBar, LogBox } from "react-native";
import { NavigationContainer, createNavigationContainerRef } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useSecureway, bootstrapSecureway } from "@/lib/secureway-store";

// Ignore benign network or offline warnings in simulator
LogBox.ignoreLogs([
  "Network request failed",
  "Google Directions API failed",
  "Cannot update a component",
]);

import { HomeScreen } from "./screens/HomeScreen";
import { LocationScreen } from "./screens/LocationScreen";
import { ContactsScreen } from "./screens/ContactsScreen";
import { RoutesScreen } from "./screens/RoutesScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { SafeJourneySetupScreen } from "./screens/SafeJourneySetupScreen";
import { SafeJourneyActiveScreen } from "./screens/SafeJourneyActiveScreen";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { CircleScreen } from "./screens/CircleScreen";
import { VoiceGuideScreen } from "./screens/VoiceGuideScreen";
import { LinkedAlertBanner } from "./components/LinkedAlertBanner";
import { bootstrapSafeJourneyStore } from "@/lib/safe-journey-store";
import { startCircle } from "@/lib/circle-store";

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef<any>();

function TabNavigator() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: "#0d1322",
          borderTopColor: "#1e293b",
          height: 64,
          paddingBottom: 8,
          paddingTop: 8,
        },
        tabBarActiveTintColor: "#0284c7",
        tabBarInactiveTintColor: "#64748b",
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
        },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: "SOS",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="shield" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Location"
        component={LocationScreen}
        options={{
          tabBarLabel: "Location",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="location" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Contacts"
        component={ContactsScreen}
        options={{
          tabBarLabel: "Contacts",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="people" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Routes"
        component={RoutesScreen}
        options={{
          tabBarLabel: "Routes",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="navigate" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          tabBarLabel: "Profile",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="person" size={size} color={color} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  const { user } = useSecureway();

  useEffect(() => {
    bootstrapSecureway();
    bootstrapSafeJourneyStore();
    startCircle();
  }, [user?.id]);

  if (!user) {
    return (
      <>
        <StatusBar barStyle="light-content" />
        <LoginScreen />
      </>
    );
  }

  return (
    <NavigationContainer ref={navigationRef}>
      <StatusBar barStyle="light-content" />
      <LinkedAlertBanner onPress={() => navigationRef.navigate("Circle")} />
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="MainTabs" component={TabNavigator} />
        <Stack.Screen name="SafeJourneySetup" component={SafeJourneySetupScreen} />
        <Stack.Screen name="SafeJourneyActive" component={SafeJourneyActiveScreen} />
        <Stack.Screen name="Circle" component={CircleScreen} />
        <Stack.Screen name="VoiceGuide" component={VoiceGuideScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

registerRootComponent(App);


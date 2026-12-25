package mpt.player;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Proxy;
import net.minecraft.network.Connection;
import net.minecraft.network.ConnectionProtocol;
import net.minecraft.network.PacketListener;
import net.minecraft.network.protocol.Packet;

/** Mojang's listener interfaces have more than a hundred methods, and all of them take one packet. */
final class Listener {
    interface Handler {
        void handle(Packet<?> packet) throws RequestError;
    }

    static <T extends PacketListener> T of(Class<T> type, ConnectionProtocol protocol, Connection connection, String name, Handler handler) {
        InvocationHandler invoked = (proxy, method, args) -> {
            if (args != null && args.length == 1 && args[0] instanceof Packet<?> packet && method.getReturnType() == void.class) {
                handler.handle(packet);
                return null;
            }
            return switch (method.getName()) {
                case "protocol" -> protocol;
                case "isAcceptingMessages" -> connection.isConnected();
                case "onDisconnect" -> null;
                case "equals" -> proxy == args[0];
                case "hashCode" -> System.identityHashCode(proxy);
                case "toString" -> name;
                default -> InvocationHandler.invokeDefault(proxy, method, args);
            };
        };
        return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] {type}, invoked));
    }

    private Listener() {}
}

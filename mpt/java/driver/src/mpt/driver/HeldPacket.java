package mpt.driver;

import net.minecraft.network.protocol.Packet;

public record HeldPacket(long number, Packet<?> packet) {}

from __future__ import annotations

from types import TracebackType

import pika
from pika.channel import Channel

from .config import RabbitMQConfig
from .handlers import MessageCallback


class RabbitMQConsumer:
    """Manages RabbitMQ connection, queue topology, and message consumption."""

    def __init__(self, config: RabbitMQConfig | None = None) -> None:
        self.config = config or RabbitMQConfig()
        self._connection: pika.BlockingConnection | None = None
        self._channel: Channel | None = None

    def connect(self) -> Channel:
        """Open a blocking connection and declare the browser exchange and queue."""
        self._connection = pika.BlockingConnection(
            parameters=pika.ConnectionParameters(host=self.config.host)
        )
        channel = self._connection.channel()
        channel.exchange_declare(
            exchange=self.config.exchange,
            exchange_type=self.config.exchange_type,
            durable=self.config.durable,
        )
        channel.queue_declare(
            queue=self.config.queue,
            durable=self.config.durable,
        )
        channel.queue_bind(
            queue=self.config.queue,
            routing_key=self.config.routing_key,
            exchange=self.config.exchange,
        )
        self._channel = channel
        return channel

    def consume(self, on_message_callback: MessageCallback) -> None:
        """Register the message callback and start consuming from the configured queue."""
        channel = self._channel or self.connect()
        channel.basic_consume(
            queue=self.config.queue,
            on_message_callback=on_message_callback,
        )
        channel.start_consuming()

    def close(self) -> None:
        """Close the RabbitMQ connection if open."""
        if self._connection is not None and self._connection.is_open:
            self._connection.close()
        self._channel = None
        self._connection = None

    def __enter__(self) -> RabbitMQConsumer:
        self.connect()
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        self.close()

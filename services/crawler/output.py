from dataclasses import dataclass
from typing import (
    Optional
)

@dataclass
class PostComment:
    post_id: str
    text: str
    author: Optional[str] = None
    author_id: Optional[str] = None
    timestamp: Optional[str] = None
    like_count: Optional[int] = None

@dataclass
class PostFrame:
    frame_bob: str
    context: Optional[str] = None

@dataclass
class PostData:
    thumbnail_frames: Optional[list[PostFrame]] = None
    comments: Optional[list[PostComment]] = None
    uploader: Optional[str] = None
    uploader_id: Optional[str] = None
    channel: Optional[str] = None
    media_type: Optional[str] = None
    like_count: Optional[int] = None
    comment_count: Optional[int] = None
    title: Optional[str] = None
    duration: Optional[float] = None

    @property
    def lack(self) -> list[str]: 
        result = []
        for k, v in self.__dict__.items():
            if v is None:
                result.append(k)
        return result          

@dataclass
class PostInformation:
    source: str
    url: str
    taken_at: Optional[str]
    caption: Optional[str]
    thumbnail_bob: Optional[str]
    data: Optional[PostData] = None
    metadata: Optional[dict] = None
    followed_tags: Optional[list[str]] = None
    looked_up: bool = False
    validations: Optional[dict] = None

    def fill_followed_tags(self, returning=True) -> "PostInformation | None":
        if self.caption is None:
            return self

        if self.followed_tags is None:
            self.followed_tags = []

        for word in (
            self.caption
                .replace("\n", " ")
                .strip()
                .split(" ")
        ):
            if word.startswith("#") and word not in self.followed_tags:
                self.followed_tags.append(word)

        if returning:
            return self

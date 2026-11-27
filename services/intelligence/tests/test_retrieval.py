from agriex_intelligence.corpus import SHARDING
from agriex_intelligence.text import tokens


def test_indic_words_stay_whole():
    # Vowel signs (matras) are combining marks; a naive \w split would break these words.
    assert tokens("धान की फसल में कीड़े") == ["धान", "की", "फसल", "में", "कीड़े"]
    assert tokens("ଧାନ ଚାଷ") == ["ଧାନ", "ଚାଷ"]


def test_stopwords_and_numbers_dropped():
    assert tokens("What is the price of 10 kg?") == ["price", "kg"]


def test_ranks_the_relevant_passage_first(retriever):
    hits = retriever.search("purple rings on lower leaves", "testcrop")
    assert "Zorblax" in hits[0].passage.text
    assert hits[0].coverage == 1.0


def test_crop_filter_excludes_other_crops(retriever):
    assert retriever.search("purple rings", "paddy") == []


def test_every_collection_declares_a_shard_decision():
    assert set(SHARDING) == {"documents", "chunks", "escalations"}

from agriex_intelligence.advisor import advise
from agriex_intelligence.answerers import Answer, Citation, StandInAnswerer


class Spy:
    name = "spy"

    def __init__(self, answer=None):
        self.calls, self._answer = 0, answer

    def answer(self, question, crop, hits):
        self.calls += 1
        return self._answer


def test_stand_in_answers_verbatim_with_a_real_citation(retriever):
    r = advise(
        "purple rings on the lower leaves after wet nights",
        "testcrop",
        retriever,
        StandInAnswerer(),
        0.5,
    )
    assert not r.escalate
    assert r.answer in r.hits[0].passage.text  # nothing invented
    assert r.sources[0]["quote"] == r.answer and r.sources[0]["page"] == 1
    assert r.grounding == 1.0


def test_out_of_scope_escalates_without_asking_any_model(retriever):
    spy = Spy()
    r = advise(
        "What is the market price of testcrop in Cuttack today?", "testcrop", retriever, spy, 0.5
    )
    assert r.escalate and r.reason == "no_relevant_source"
    assert spy.calls == 0


def test_fabricated_citation_is_rejected(retriever):
    fake = Answer(
        "Spray 5 litres of Fictocide-7 per acre.",
        [Citation(0, "Spray 5 litres of Fictocide-7 per acre.")],
        "fake",
    )
    r = advise("zorblax blight purple rings", "testcrop", retriever, Spy(fake), 0.5)
    assert r.escalate and r.reason == "no_verified_citation"


def test_citation_to_a_passage_that_was_not_retrieved_is_rejected(retriever):
    fake = Answer(
        "Remove and burn the ringed leaves at first sight.",
        [Citation(99, "Remove and burn the ringed leaves at first sight.")],
        "fake",
    )
    assert advise("zorblax blight purple rings", "testcrop", retriever, Spy(fake), 0.5).escalate


def test_declined_answer_escalates(retriever):
    r = advise(
        "zorblax blight purple rings",
        "testcrop",
        retriever,
        Spy(Answer("", [], "fake", declined=True)),
        0.5,
    )
    assert r.escalate and r.reason == "declined"

import { AnswerShape, ANSWER_SHAPES } from "@/components/game/AnswerShape";

const ANSWERS = ["Mars", "Saturn", "Venus", "Mercury"];
// Which answer each illustrated phone taps. Two are right, one is not.
const PHONES = [1, 0, 1];

/** An illustration of one live round, not live activity: ask, tap, reveal. */
export function RoomScene() {
  return (
    <div className="room-scene" role="img"
      aria-label="Illustration: a host screen shows a question, three phones tap an answer, then the right answer is revealed">
      <div className="room-screen" aria-hidden="true">
        <img src="/prints/science.webp" alt="" loading="lazy" width="720" height="427" />
        <p className="font-display">Which planet is famous for its rings?</p>
        <div className="room-answers">
          {ANSWERS.map((answer, index) => (
            <span key={answer} className={`room-answer tile-${ANSWER_SHAPES[index]}${index === 1 ? " is-right" : ""}`}>
              <AnswerShape shape={ANSWER_SHAPES[index]} />{answer}
            </span>
          ))}
        </div>
      </div>
      <div className="room-phones" aria-hidden="true">
        {PHONES.map((pick, phone) => (
          <span key={phone} className="room-phone">
            {ANSWER_SHAPES.map((shape, index) => (
              <i key={shape} className={`tile-${shape}${index === pick ? ` is-tapped tap-${phone}` : ""}`}>
                <AnswerShape shape={shape} />
              </i>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

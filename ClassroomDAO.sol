// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Checkpoints} from "@openzeppelin/contracts/utils/structs/Checkpoints.sol";

contract ClassroomDAO {
    using Checkpoints for Checkpoints.Trace208;

    struct Proposal {
        string title;
        string[] options;
        uint208[] totals;
        uint48 snapshot;
        uint64 deadline;
        uint256 eligible;
        uint256 ballots;
        address donor;
        address newcomer;
        uint208 transferAmount;
        bool finalized;
        bool transferred;
    }

    uint48 private revision = 1;
    uint208 public totalWeight;
    uint208 public immutable joiningWeight;
    mapping(uint256 => uint208) public snapshotTotal;
    uint256 public memberCount;
    uint256 public pendingTransfer;
    mapping(address => Checkpoints.Trace208) private weights;
    Proposal[] private proposals;
    mapping(uint256 => mapping(address => bool)) public voted;

    event Opened(uint256 indexed id, uint64 deadline, bool isTransfer);
    event Voted(uint256 indexed id, address indexed voter, uint256 option, uint208 weight);
    event Finalized(uint256 indexed id);
    event MemberAdded(address indexed member, uint208 weight);
    event WeightTransferred(address indexed donor, address indexed newcomer, uint208 amount);

    constructor(address[] memory founders, uint208[] memory allocations) {
        require(founders.length >= 2 && founders.length <= 3, "Use two or three founders");
        require(founders.length == allocations.length, "Allocation count");
        uint208 sum;
        for (uint256 i = 0; i < founders.length; i++) {
            address founder = founders[i];
            uint208 weight = allocations[i];
            require(founder != address(0) && weight != 0 && weightOf(founder) == 0, "Invalid founder");
            weights[founder].push(revision, weight);
            sum += weight;
        }
        for (uint256 i = 0; i < allocations.length; i++) {
            require(allocations[i] <= sum / 2, "Founder exceeds 50%");
        }
        joiningWeight = sum < 10 ? sum : 10;
        totalWeight = sum;
        memberCount = founders.length;
    }

    function weightOf(address member) public view returns (uint208) {
        return weights[member].latest();
    }

    function proposalCount() external view returns (uint256) {
        return proposals.length;
    }

    function propose(string calldata title, string[] calldata options, uint64 deadline) external returns (uint256 id) {
        require(options.length >= 2 && options.length <= 16, "Two to sixteen options");
        id = open(title, deadline);
        Proposal storage p = proposals[id];
        for (uint256 i = 0; i < options.length; i++) {
            require(bytes(options[i]).length != 0, "Empty option");
            p.options.push(options[i]);
            p.totals.push(0);
        }
        emit Opened(id, deadline, false);
    }

    function proposeTransfer(address newcomer, uint208 amount, uint64 deadline) external returns (uint256 id) {
        require(amount != 0 && amount <= weightOf(msg.sender), "Invalid weight");
        return proposeMember(newcomer, amount, deadline);
    }

    function proposeAdmission(address newcomer, uint64 deadline) external returns (uint256) {
        require(totalWeight <= type(uint208).max - joiningWeight, "Weight limit");
        return proposeMember(newcomer, 0, deadline);
    }

    function proposeMember(address newcomer, uint208 amount, uint64 deadline) private returns (uint256 id) {
        require(pendingTransfer == 0, "Membership vote already open");
        require(newcomer != address(0) && weights[newcomer].length() == 0, "New founder required");
        id = open(amount == 0 ? unicode"Приём участника" : unicode"Передача голосов", deadline);
        Proposal storage p = proposals[id];
        p.donor = msg.sender;
        p.newcomer = newcomer;
        p.transferAmount = amount;
        p.options.push(unicode"За");
        p.options.push(unicode"Против");
        p.totals.push(0);
        p.totals.push(0);
        pendingTransfer = id + 1;
        emit Opened(id, deadline, true);
    }

    function open(string memory title, uint64 deadline) private returns (uint256 id) {
        require(weightOf(msg.sender) != 0, "Current founder required");
        require(bytes(title).length != 0 && deadline > block.timestamp, "Invalid title or deadline");
        id = proposals.length;
        Proposal storage p = proposals.push();
        p.title = title;
        p.deadline = deadline;
        snapshotTotal[id] = totalWeight;
        p.snapshot = revision;
        p.eligible = memberCount;
    }

    // Вызывается транзакцией: контракт проверяет участника и добавляет его вес к варианту.
    function votingWeight(uint256 id, address member) public view returns (uint208) {
        return weights[member].upperLookupRecent(proposals[id].snapshot);
    }

    function vote(uint256 id, uint256 option) external {
        Proposal storage p = proposals[id];
        require(!p.finalized && block.timestamp < p.deadline, "Voting closed");
        require(option < p.options.length && !voted[id][msg.sender], "Invalid or duplicate vote");
        uint208 weight = votingWeight(id, msg.sender);
        require(weight != 0, "Snapshot founder required");
        voted[id][msg.sender] = true;
        p.totals[option] += weight;
        p.ballots++;
        emit Voted(id, msg.sender, option, weight);
        if (p.ballots == p.eligible) {
            finalize(id);
        }
    }

    function finalize(uint256 id) public {
        Proposal storage p = proposals[id];
        require(!p.finalized && closed(p), "Voting is open or finalized");
        p.finalized = true;
        if (p.donor != address(0)) {
            pendingTransfer = 0;
            if (p.totals[0] > snapshotTotal[id] / 2) {
                revision++;
                uint208 amount = p.transferAmount;
                if (amount == 0) {
                    amount = joiningWeight;
                    totalWeight += amount;
                } else {
                    uint208 remaining = weightOf(p.donor) - amount;
                    weights[p.donor].push(revision, remaining);
                    if (remaining == 0) memberCount--;
                    emit WeightTransferred(p.donor, p.newcomer, amount);
                }
                weights[p.newcomer].push(revision, amount);
                memberCount++;
                p.transferred = true;
                emit MemberAdded(p.newcomer, amount);
            }
        }
        emit Finalized(id);
    }

    function closed(Proposal storage p) private view returns (bool) {
        return p.ballots == p.eligible || block.timestamp >= p.deadline;
    }

    function getProposal(uint256 id) external view returns (Proposal memory) {
        return proposals[id];
    }

    function result(uint256 id) external view returns (bool ended, uint256 winningOptions) {
        Proposal storage p = proposals[id];
        ended = closed(p);
        if (!ended) return (false, 0);
        if (p.newcomer != address(0)) {
            return (true, p.totals[0] > snapshotTotal[id] / 2 ? 1 : 2);
        }
        uint208 participation;
        uint208 maximum = 0;
        for (uint256 i = 0; i < p.totals.length; i++) {
            uint208 weight = p.totals[i];
            participation += weight;
            if (weight > maximum) {
                maximum = weight;
                winningOptions = uint256(1) << i;
            } else if (weight == maximum && weight != 0) {
                winningOptions |= uint256(1) << i;
            }
        }
        if (participation <= snapshotTotal[id] / 2) winningOptions = 0;
    }
}
